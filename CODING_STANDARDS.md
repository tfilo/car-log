# Coding standards

Rules applied when reviewing a change.

## Platforms

- **The target platforms are Linux and macOS.** Development and CI run only on Linux and macOS. Code, scripts and tooling need to work there; Windows compatibility is not a goal, so a review does not report Windows-only problems.

## Dependencies

- **Deprecated APIs are never used.** No function, hook, component, option or utility marked `@deprecated` by a library or by this codebase; use the replacement its deprecation note names (for example `useSelector` instead of `useStore` from `@tanstack/react-form`). ESLint's `@typescript-eslint/no-deprecated` rule enforces this.

## Testing

- **Input boundaries are tested at their edges.** Every function that parses or validates external input (environment variables, form and request data, imported files, wall-clock date and time strings) has tests that feed it impossible values (such as February 30, hour 25 or month 13) and malformed values (wrong format, extra or missing parts), and assert that each one is rejected with a clear error.
- **E2E tests follow one user journey per feature.** A Playwright test walks what a User does and sees from start to end. Refusals and validation edge cases are tested in Vitest, at the function that checks the input.

## Correctness

- **A write to a row that was read earlier, outside a transaction, still works when the row has been deleted in between.** Use `updateMany`/`deleteMany` and check the returned count, or catch Prisma's not-found error (`P2025`). For example, extending a **Session** that a logout in another tab has just deleted must log the request out, not fail.
- **Anything a visitor who is not logged in can call answers the same way, in content and in timing, whether or not a User with that email or username exists.** Do the same kind of work in both cases: **Registration**, for example, emails the address either way: a verification link, or a login link saying the address is already registered.
- **Every form that calls a server function shows a translated message when the call fails for a reason other than a domain refusal.** Forms and buttons call server functions through the `runAction` wrapper (`src/run-action.ts`), which turns unexpected failures into the `UNEXPECTED` message.

## Forms

- **Form validators are pure checks.** Code under `validators` (`onChange`, `onBlur`, `onSubmit` and their `…Async` forms) only reads input and returns errors. Every mutation (a server function that creates a session, registers a user, sends an email or writes data) runs in the form's `onSubmit` handler.
- **A form with a refusal about one of its fields reports refusals with `placeRefusal`** (`src/form-refusal.ts`), never by writing an error into the form itself; a form with none only shows toasts. The form only declares `fieldOfError`, the field each error code is about, and passes the translated message. The function shows it under that field until the User changes any value, or in a toast when the refusal is about no single field or that field is not on screen.
- **A form's buttons (such as Save and Cancel) are wrapped in a `Flex`.**

## User interface

- **How an action went is a toast** (react-toastify), shown with `showToast` or, for a page's actions, `showOutcome` (`src/components/toast.tsx`); never a `Notice` that appears in the page. Use `'success'` when something was saved, created, updated or deleted, `'info'` for general information, `'warning'` when it was done but not fully (the person was not emailed), and `'error'` when it failed. Info and success close themselves; a warning or an error stays until the User closes it. A successful action that ends a page (Registration, password reset) shows its toast and moves on, usually to the login page. A form's error about the whole form is a toast; an error about one field stays under that field. Inside a `FormModal`, give the toast the modal's `toastContainerId`: the page behind an open modal is inert, its toasts too. Toasts are shown only by `AppToastContainer` (`src/components/toast-container.tsx`), never by a bare `ToastContainer`: it gives them the Slovak close button, and `styles.css` gives them the tope-ui theme colors.
- **A message that is part of the page is a tope-ui `Notice`, not a plain paragraph.** That covers an intro before a form, an empty state, a warning before an irreversible action, and a page that cannot be shown (`variant='danger'`, such as an invalid link or a list that failed to load). Inside a `Grid`, a `Notice` sits in its own `Column` (`colspan` to span the row when needed). Exceptions: a confirmation `Modal`'s own `body` and a calculated value, such as the Unit price in the Refueling form, stay plain text, and so do the texts of the Vehicle picture section.
- **A hint for a field is the field component's `hint` prop.** Pass it the translated text (`hint={t('…')}`); tope-ui shows it under the field, above its errors. Only a control that is not a tope-ui form component, such as the map in the Refueling form, writes its hint as `<p className='text-sm text-secondary'>` directly under it. A hint is never a `Notice`, a placeholder, or a paragraph above the form or under another field.
- **A list with no rows shows only its empty-state `Notice`.** A Table that loads its rows with `onFetch` stays mounted, hidden with `className='hidden'` on a wrapper, so it can load the list again after the first row is added.
- **A Table's row actions sit in a last column that is pinned to the right edge.** The column's `header` is the translated "actions" title and its `additionalClassName` is `'w-none whitespace-nowrap border-l text-right sticky right-none bg-white'`. The column then only takes the buttons' width, stays visible while the Table scrolls sideways, and its white background hides the cells that scroll beneath it.
- **Clicking a Table row opens that row's detail, or its edit `Modal`.** Use the Table's `onRowClick` for this, not an edit or detail button in the actions column.
- **A Table with more than 3 columns, or with long content that does not wrap, provides `renderMobileRow`.** It lays the row out for phones and other narrow screens.
- **When a row has more than 3 actions at a time, the actions column shows a `Dropdown` instead of separate buttons.** Its trigger is icon-only, three vertical dots (`EllipsisVerticalIcon` with `showChevron={false}`), and each action is one of its options.
- **Action buttons on a row or an item are icon-only.** These are the buttons in a Table's actions column, and any `Button` that acts on one row or item. Each one gets an `icon`, `variant='transparent'` and `showChildren={false}`, with the translated label as its children: tope-ui then uses that label as the icon's accessible name and tooltip. Destructive actions (delete, reject) use `transparent` too, not `danger`: the confirmation `Modal` carries the danger styling. A `Card`'s action button is already icon-only (`actionIcon` with `actionLabel`). Page-level buttons (such as Add) and form buttons keep their text.
