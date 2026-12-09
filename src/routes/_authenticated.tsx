import { createFileRoute, redirect } from '@tanstack/react-router';

// Layout for every page that needs a logged-in User. Everyone else goes to login, which returns them here afterwards.
// This guards the pages only: each server function that reads or changes private data checks the session itself.
export const Route = createFileRoute('/_authenticated')({
    beforeLoad: ({ context, location }) => {
        if (!context.user) {
            throw redirect({ to: '/login', search: { redirect: location.href } });
        }
        return { user: context.user };
    }
});
