import { PageBody, Topbar } from "@/components/shell";
import { ButtonLink, EmptyState } from "@/components/ui";

export default function NotFound() {
  return (
    <>
      <Topbar title="Page not found" />
      <PageBody>
        <EmptyState icon="search" title="Nothing here" body="That page doesn't exist. Your drafts and queue are safe." action={<ButtonLink href="/dashboard" icon="dash">Back to dashboard</ButtonLink>} />
      </PageBody>
    </>
  );
}
