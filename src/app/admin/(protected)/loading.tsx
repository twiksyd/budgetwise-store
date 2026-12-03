export default function AdminProtectedLoading() {
  return (
    <div className="flex animate-pulse flex-col gap-6" aria-busy="true">
      <div className="space-y-2">
        <div className="bg-muted h-7 w-48 rounded-lg" />
        <div className="bg-muted/70 h-4 w-80 max-w-full rounded-md" />
      </div>
      <div className="surface-premium rounded-xl p-4">
        <div className="space-y-3">
          <div className="bg-muted h-10 w-full rounded-lg" />
          <div className="bg-muted/70 h-12 w-full rounded-lg" />
          <div className="bg-muted/70 h-12 w-full rounded-lg" />
          <div className="bg-muted/70 h-12 w-full rounded-lg" />
        </div>
      </div>
    </div>
  );
}
