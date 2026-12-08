export function ConceptArt({ index }: { index: number }) {
  const headline = [
    "Find your\nstillness.",
    "The quiet\nside of Bali.",
    "A place to\ncome back to.",
  ][index % 3];
  return (
    <div className={`portal-art art-${index % 3}`} aria-hidden="true">
      <div className="portal-art-nav">
        <span>ARUNA</span>
        <span>STAY &nbsp; EXPERIENCE</span>
      </div>
      <div className="portal-art-photo" />
      <div className="portal-art-copy">
        <b>{headline}</b>
        <span>ARUNA RETREAT · BALI</span>
      </div>
    </div>
  );
}
