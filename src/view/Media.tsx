// Renders resolved media: an image, a sandboxed HTML page, text, or a notice
// when the server could not load the file.
import type { ResolvedMedia } from "../shared/cards.js";

export function Media({ media, title, height }: { media: ResolvedMedia; title: string; height?: number }) {
  switch (media.kind) {
    case "image":
      return <img src={media.src} alt={media.caption ?? title} loading="lazy" />;
    case "html":
      return (
        <iframe
          className="frame"
          title={media.caption ?? title}
          sandbox="allow-scripts"
          srcDoc={media.html}
          style={height ? { height } : undefined}
        />
      );
    case "text":
      return <pre className="pane-text">{media.text}</pre>;
    case "missing":
      return <p className="missing">Not shown: {media.reason}</p>;
  }
}
