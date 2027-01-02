/** Where a search answer came from. Google's terms ask for its search suggestions to be shown. */
export default function Sources({ sources, suggestions }: { sources: { url: string; title: string }[]; suggestions?: string }) {
  return (
    <>
      {!!sources.length && (
        <div className="sources">
          {sources.map((s) => (
            <a key={s.url} href={s.url} target="_blank" rel="noreferrer nofollow">{s.title || "Source"}</a>
          ))}
        </div>
      )}
      {suggestions && (
        // No scripts; links open in a new tab.
        <iframe
          className="suggestions"
          title="Google Search suggestions"
          sandbox="allow-popups allow-popups-to-escape-sandbox"
          srcDoc={`<base target="_blank">${suggestions}`}
        />
      )}
    </>
  );
}
