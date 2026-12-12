import type { ReactNode } from 'react';
import { Flex, Page, Section } from '@tfilo/tope-ui';

/** A page that only tells the visitor something, such as a sent email or a refused link, with one way to go on. */
export function MessagePage({
    title,
    action,
    children,
    'data-testid': testId
}: Readonly<{ title: string; action: ReactNode; children: ReactNode; 'data-testid': string }>) {
    return (
        <Page
            data-testid={testId}
            title={title}
        >
            <Section>
                {children}
                <Flex justify='start'>{action}</Flex>
            </Section>
        </Page>
    );
}
