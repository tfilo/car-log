import Handlebars from 'handlebars';
import nodemailer from 'nodemailer';
import { getEnv, type Env } from '../config/env.server';
import { i18n } from '../i18n';
import type { Email, EmailTemplates, Mailer } from './mailer.types';
import skAccountApproved from './templates/sk/account-approved.hbs?raw';
import skAccountPending from './templates/sk/account-pending.hbs?raw';
import skAccountRejected from './templates/sk/account-rejected.hbs?raw';
import skRegistrationAccountExists from './templates/sk/registration-account-exists.hbs?raw';
import skRegistrationVerification from './templates/sk/registration-verification.hbs?raw';

type TemplateName = keyof EmailTemplates;

// Templates are bundled as text at build time, one folder per language.
const templateSources: Record<string, Record<TemplateName, string>> = {
    sk: {
        'registration-verification': skRegistrationVerification,
        'registration-account-exists': skRegistrationAccountExists,
        'account-pending': skAccountPending,
        'account-approved': skAccountApproved,
        'account-rejected': skAccountRejected
    }
};

// The i18next key of each template's subject.
const subjectKeys: Record<TemplateName, string> = {
    'registration-verification': 'email.registrationVerification.subject',
    'registration-account-exists': 'email.registrationAccountExists.subject',
    'account-pending': 'email.accountPending.subject',
    'account-approved': 'email.accountApproved.subject',
    'account-rejected': 'email.accountRejected.subject'
};

const compiled = new Map<string, Handlebars.TemplateDelegate>();

function compiledTemplate(language: string, template: TemplateName) {
    const key = `${language}/${template}`;
    let render = compiled.get(key);
    if (!render) {
        const source = templateSources[language]?.[template] ?? templateSources.sk[template];
        // strict: a variable the template uses but the email lacks is an error rather than an empty string.
        render = Handlebars.compile(source, { strict: true });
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
        // Port 465 uses TLS from the start; other ports upgrade with STARTTLS when the server offers it.
        secure: smtp.port === 465,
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
