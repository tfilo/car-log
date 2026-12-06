/* eslint-disable react-refresh/only-export-components */
import { createFileRoute } from '@tanstack/react-router';
import { Page } from '@tfilo/tope-ui';

export const Route = createFileRoute('/')({
    component: RouteComponent
});

function RouteComponent() {
    return <Page title='Hello World!'></Page>;
}
