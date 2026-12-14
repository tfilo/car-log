// Server functions for the Categories section of the vehicle edit page and for the Výdavky page. Each one resolves the
// session, validates its input with the shared schema, calls the Category services with the current wall-clock time,
// and turns a refused operation into an error code that the page translates. Their bodies run only on the server.
import { createServerFn } from '@tanstack/react-start';
import { toResult, type ActionResult } from '../action-result';
import type { SessionUser } from '../auth/auth.types';
import { readSessionUser } from '../auth/session-cookie.server';
import { vehicleIdSchema } from '../vehicles/vehicles.schema';
import { wallClockNow } from '../wall-clock';
import { CategoriesError, CategoriesErrorCode, isCategoriesError } from './categories.errors';
import { categoryIdSchema, createCategorySchema, updateCategorySchema } from './categories.schema';
import { createCategory, deleteCategory, listCategories, updateCategory, type CategoryListItem } from './categories.server';

/** The outcome of an action on Categories: its value, or why it was refused. */
export type CategoriesResult<T> = ActionResult<T, CategoriesErrorCode>;

/** The logged-in User who owns the Vehicles. Without a session the request is refused. */
async function requireOwner(): Promise<SessionUser> {
    const user = await readSessionUser();
    if (!user) {
        throw new CategoriesError(CategoriesErrorCode.UNAUTHENTICATED);
    }
    return user;
}

export const listCategoriesFn = createServerFn({ method: 'GET' })
    .validator(vehicleIdSchema)
    .handler(({ data }): Promise<CategoriesResult<CategoryListItem[]>> =>
        toResult(isCategoriesError, async () => listCategories(await requireOwner(), data.vehicleId, wallClockNow()))
    );

export const createCategoryFn = createServerFn({ method: 'POST' })
    .validator(createCategorySchema)
    .handler(({ data: { vehicleId, ...input } }): Promise<CategoriesResult<{ id: string }>> =>
        toResult(isCategoriesError, async () => createCategory(await requireOwner(), vehicleId, input, wallClockNow()))
    );

export const updateCategoryFn = createServerFn({ method: 'POST' })
    .validator(updateCategorySchema)
    .handler(({ data: { categoryId, ...input } }): Promise<CategoriesResult<void>> =>
        toResult(isCategoriesError, async () => updateCategory(await requireOwner(), categoryId, input, wallClockNow()))
    );

export const deleteCategoryFn = createServerFn({ method: 'POST' })
    .validator(categoryIdSchema)
    .handler(({ data }): Promise<CategoriesResult<void>> =>
        toResult(isCategoriesError, async () => deleteCategory(await requireOwner(), data.categoryId))
    );
