import PageHeader from "../components/PageHeader";

/** Any address no route answers to: a mistyped link, or one from long ago. */
export default function NotFound() {
  return (
    <>
      <PageHeader title="Page not found" back="/" />
      <p>There is no page at this address.</p>
    </>
  );
}
