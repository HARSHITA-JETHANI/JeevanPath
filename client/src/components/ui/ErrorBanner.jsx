export default function ErrorBanner({ error, onRetry }) {
  if (!error) return null;
  return (
    <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
      <p className="font-medium">{error.message ?? 'Something went wrong.'}</p>
      {Array.isArray(error.details) && error.details.length > 0 && (
        <ul className="mt-2 list-disc pl-5">
          {error.details.map((d, i) => (
            <li key={`${d.field ?? 'detail'}-${i}`}>{d.field ? `${d.field}: ${d.message}` : d.message}</li>
          ))}
        </ul>
      )}
      {onRetry && (
        <button type="button" onClick={onRetry} className="mt-3 rounded-md bg-red-600 px-3 py-1.5 text-white hover:bg-red-700">
          Try again
        </button>
      )}
    </div>
  );
}
