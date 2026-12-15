# Notice

## When to use

Use `Notice` for a **static message box** inside a page or form: a hint before a form, a confirmation after an action, a warning or an error description.

- `info` and `success` show a circle with `i`, `warning` and `danger` show a triangle with `!`.
- The background uses the lightest theme shade of the variant color, the icon uses the regular color.
- It is a standalone component with no form context. It cannot be closed, has no actions and is not announced to screen readers. For a confirmation that needs a user decision use `Modal`.

## Import

```tsx
import { Notice } from '@tfilo/tope-ui';
```

```tsx
<Notice>Používateľ bude hneď aktívny a dostane e-mail s odkazom, cez ktorý si sám nastaví heslo.</Notice>

<Notice variant='success'>Zmeny boli úspešne uložené.</Notice>

<Notice variant='warning'>Platnosť hesla vyprší o 3 dni.</Notice>

<Notice variant='danger'>Záznam sa nepodarilo uložiť.</Notice>
```

Place it like any other block, for example in a `Column` spanning the whole `Grid` row, or directly inside a `Page` or `Section`.

## Props

| Prop          | Type                                           | Required | Default  | Description                                      |
| ------------- | ---------------------------------------------- | -------- | -------- | ------------------------------------------------ |
| `children`    | `ReactNode`                                    | Yes      | -        | Content of the notice, plain text or inline JSX. |
| `variant`     | `'info' \| 'success' \| 'warning' \| 'danger'` | No       | `'info'` | Visual variant, sets the colors and the icon.    |
| `data-testid` | `string`                                       | No       | -        | Test id of the notice. See [Testing](#testing).  |

### Colors

| Variant   | Background            | Icon      |
| --------- | --------------------- | --------- |
| `info`    | `primary-extra-light` | `primary` |
| `success` | `success-light`       | `success` |
| `warning` | `warning-light`       | `warning` |
| `danger`  | `danger-light`        | `danger`  |

Colors come from the theme, customize them as described in `references/theme.md`.

## Types

```ts
export interface NoticeProps {
    children: React.ReactNode;
    variant?: 'info' | 'success' | 'warning' | 'danger';
    'data-testid'?: string;
}
```

## Testing

| Element                | data-testid / selector |
| ---------------------- | ---------------------- |
| Notice (outer `<div>`) | `{testid}`             |

Cypress example:

```ts
cy.get('[data-testid="user-info"]').should('contain.text', 'Používateľ bude hneď aktívny');
```

Playwright example:

```ts
await expect(page.getByTestId('user-info')).toContainText('Používateľ bude hneď aktívny');
```
