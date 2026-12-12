// Status history of one request (data from CZ-4's timeline API), oldest first.
const timeFormat = new Intl.DateTimeFormat('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export default function Timeline({ entries }) {
  if (!entries?.length) return null;
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="mb-3 font-semibold">Timeline</h2>
      <ol className="relative space-y-3 border-l-2 border-slate-200 pl-4">
        {entries.map((entry) => (
          <li key={entry.id} className="relative">
            <span className="absolute -left-[1.4rem] top-1.5 h-3 w-3 rounded-full border-2 border-white bg-red-600" aria-hidden="true" />
            <p className="font-medium">{entry.label}</p>
            <p className="text-xs text-slate-500">
              {timeFormat.format(new Date(entry.at))} · {entry.actor.displayName}
            </p>
            {entry.note && <p className="text-sm text-slate-600">{entry.note}</p>}
          </li>
        ))}
      </ol>
    </section>
  );
}
