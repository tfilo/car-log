import Handlebars from 'handlebars';
import nodemailer from 'nodemailer';
import { getEnv, type Env } from '../config/env.server';
import { i18n } from '../i18n';
import type { Email, EmailTemplates, Mailer } from './mailer.types';
import skUserApproved from './templates/sk/user-approved.hbs?raw';
import skUserPending from './templates/sk/user-pending.hbs?raw';
import skUserRejected from './templates/sk/user-rejected.hbs?raw';
import skRegistrationUserExists from './templates/sk/registration-user-exists.hbs?raw';
import skRegistrationVerification from './templates/sk/registration-verification.hbs?raw';
import skPasswordReset from './templates/sk/password-reset.hbs?raw';
import skUserCreated from './templates/sk/user-created.hbs?raw';
import skEmailChangeVerification from './templates/sk/email-change-verification.hbs?raw';
import skEmailChangeRequested from './templates/sk/email-change-requested.hbs?raw';

type TemplateName = keyof EmailTemplates;

// Templates are bundled as text at build time, one folder per language.
const templateSources: Record<string, Record<TemplateName, string>> = {
    sk: {
        'registration-verification': skRegistrationVerification,
        'registration-user-exists': skRegistrationUserExists,
        'user-pending': skUserPending,
        'user-approved': skUserApproved,
        'user-rejected': skUserRejected,
        'password-reset': skPasswordReset,
        'user-created': skUserCreated,
        'email-change-verification': skEmailChangeVerification,
        'email-change-requested': skEmailChangeRequested
    }
};

// The i18next key of each template's subject.
const subjectKeys: Record<TemplateName, string> = {
    'registration-verification': 'email.registrationVerification.subject',
    'registration-user-exists': 'email.registrationUserExists.subject',
    'user-pending': 'email.userPending.subject',
    'user-approved': 'email.userApproved.subject',
    'user-rejected': 'email.userRejected.subject',
    'password-reset': 'email.passwordReset.subject',
    'user-created': 'email.userCreated.subject',
    'email-change-verification': 'email.emailChangeVerification.subject',
    'email-change-requested': 'email.emailChangeRequested.subject'
};

const compiled = new Map<string, Handlebars.TemplateDelegate>();

// Templates render a number of hours as `{{hours validHours}}`, so the duration comes from the code that sets it and
// is declined in the current language: "1 hodinu", "3 hodiny", "72 hodín".
const handlebars = Handlebars.create();
handlebars.registerHelper('hours', (count: number) => i18n.t('email.hours', { count }));

function compiledTemplate(language: string, template: TemplateName) {
    const key = `${language}/${template}`;
    let render = compiled.get(key);
    if (!render) {
        const source = templateSources[language]?.[template] ?? templateSources.sk[template];
        // strict: a variable the template uses but the email lacks is an error rather than an empty string.
        render = handlebars.compile(source, { strict: true });
        compiled.set(key, render);
    }
    return render;
}

/** Renders an email in the current language: the subject from i18next, the HTML body from its Handlebars template. */
export function renderEmail(email: Email): { subject: string; html: string } {
    const language = i18n.language;
    return {
        subject: i18n.t(subjectKeys[email.template]),
        html: compiledTemplate(language, email.template)(email.variables)
    };
}

/** A mailer that sends rendered emails over SMTP. */
export function createSmtpMailer(smtp: Env['smtp']): Mailer {
    const transport = nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        // Port 465 uses TLS from the start. Other ports upgrade with STARTTLS: always when TLS is required, so a server
        // that cannot upgrade gets neither the login nor the email, and otherwise only when the server offers it.
        secure: smtp.port === 465,
        requireTLS: smtp.requireTls,
        auth: smtp.user === undefined ? undefined : { user: smtp.user, pass: smtp.password }
    });
    return {
        send: async (email) => {
            const { subject, html } = renderEmail(email);
            await transport.sendMail({ from: smtp.from, to: email.to, subject, html });
        }
    };
}

let mailer: Mailer | undefined;

/** The running app's mailer, configured from the environment on first use. */
export function getMailer(): Mailer {
    mailer ??= createSmtpMailer(getEnv().smtp);
    return mailer;
}
