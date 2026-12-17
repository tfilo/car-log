import { describe, expect, it } from 'vitest';
import { AuthError, AuthErrorCode, isAuthError } from './auth/auth.errors';
import { CategoriesError, CategoriesErrorCode, isCategoriesError } from './categories/categories.errors';
import { DomainError } from './domain-error';
import { ExpensesError, ExpensesErrorCode, isExpensesError } from './expenses/expenses.errors';
import { ImportError, ImportErrorCode, isImportError } from './import/import.errors';
import { ProfileError, ProfileErrorCode, isProfileError } from './profile/profile.errors';
import { RefuelingsError, RefuelingsErrorCode, isRefuelingsError } from './refuelings/refuelings.errors';
import { UsersError, UsersErrorCode, isUsersError } from './users/users.errors';
import { VehiclesError, VehiclesErrorCode, isVehiclesError } from './vehicles/vehicles.errors';

const modules = [
    { name: 'AuthError', error: new AuthError(AuthErrorCode.TOKEN_USED), code: 'TOKEN_USED', guard: isAuthError },
    {
        name: 'CategoriesError',
        error: new CategoriesError(CategoriesErrorCode.CATEGORY_IN_USE),
        code: 'CATEGORY_IN_USE',
        guard: isCategoriesError
    },
    {
        name: 'ExpensesError',
        error: new ExpensesError(ExpensesErrorCode.EXPENSE_NOT_FOUND),
        code: 'EXPENSE_NOT_FOUND',
        guard: isExpensesError
    },
    { name: 'ImportError', error: new ImportError(ImportErrorCode.INVALID_FILE), code: 'INVALID_FILE', guard: isImportError },
    { name: 'ProfileError', error: new ProfileError(ProfileErrorCode.WRONG_PASSWORD), code: 'WRONG_PASSWORD', guard: isProfileError },
    { name: 'RefuelingsError', error: new RefuelingsError(RefuelingsErrorCode.DUPLICATE), code: 'DUPLICATE', guard: isRefuelingsError },
    { name: 'UsersError', error: new UsersError(UsersErrorCode.LAST_ADMIN), code: 'LAST_ADMIN', guard: isUsersError },
    { name: 'VehiclesError', error: new VehiclesError(VehiclesErrorCode.FUEL_IN_USE), code: 'FUEL_IN_USE', guard: isVehiclesError }
];

describe('DomainError', () => {
    it.each(modules)('$name has its code and its name', ({ name, error, code }) => {
        expect(error).toBeInstanceOf(DomainError);
        expect(error).toBeInstanceOf(Error);
        expect(error.code).toBe(code);
        expect(error.message).toBe(code);
        expect(error.name).toBe(name);
    });

    it.each(modules)('$name is recognised by the guard of its own module only', ({ name, error }) => {
        expect(modules.filter(({ guard }) => guard(error)).map((module) => module.name)).toEqual([name]);
    });
});
