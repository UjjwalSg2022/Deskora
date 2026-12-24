import { SystemStatus } from './SystemStatus';

/** Temporary start page. The public landing page replaces it in Phase 5. */
export function HomePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-start justify-center gap-6 px-6 py-12">
      <img src="/favicon.svg" alt="" className="size-10" />
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Deskora</h1>
        <p className="text-ink-muted mt-2 text-base leading-6">
          Customer support in one workspace. The foundation is running; sign-in arrives in the next
          phase.
        </p>
      </div>
      <SystemStatus />
    </main>
  );
}
