# A User created by an Admin gets their own email, with a password link valid for 72 hours

When an **Admin** creates a **User**, the new **User** gets the email `user-created` ("Bol vám vytvorený účet"), not the "Zabudnuté heslo" email `password-reset`. It tells them an **Admin** created an account for them, and its link to set a password works for 72 hours instead of 1. Both emails come from the same code (`sendPasswordLink` in `src/auth/password-reset.server.ts`): the same single-use, hashed **Password reset token**, the same reset page and the same password rules. Only the wording and the validity differ, and `LINK_VALID_HOURS` in `src/auth/link-validity.ts` is the one place each validity is set.

This replaces what issues #3 (story 27 and the Password reset token data note) and #8 first asked for: "exactly the same password-reset email, valid for the same time".

## Why

- The "Zabudnuté heslo" email says that someone asked for a new password and that the reader may ignore it. A person who never asked for an account would read that as a mistake or as phishing and ignore it.
- The 1-hour reset link is short because the person just asked for it and is waiting for it. A created **User** doesn't expect the email and may not read it for a day or a weekend, so 72 hours gives them a realistic chance to use it.

## Considered Options

- **Send the standard `password-reset` email with its 1-hour link**: rejected for the reasons above. The **User** would usually have to find "Zabudnuté heslo" themselves.

## Consequences

- An unused link stays valid longer, so it is a target for longer. It is still single-use, stored only as a hash, and works only while the **User** is **Active**.
- Until the created **User** sets their password, nobody can log in as them: their password hash is of a random secret nobody knows. A created **Admin** who has not set a password does not count towards the last-**Admin** rule.
- If the email fails or the link expires, the **User** is kept and can get a new link from "Zabudnuté heslo", which uses the standard 1-hour email.
