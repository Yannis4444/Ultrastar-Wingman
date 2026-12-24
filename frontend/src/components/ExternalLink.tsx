import { Icon } from "./icons";
import "./ExternalLink.css";

interface Props {
  href: string;
  /** What the link opens, a fragment with no period: "Open usdb.animux.de". */
  children: string;
  className?: string;
}

/**
 * A link in a line of text that leaves Wingman: the words, underlined in the
 * line's own colour, and the `external-link` glyph after them, the song
 * modal's mark for a link that leaves. A new tab, so the page the reader was
 * on (a half-filled setting, the downloads panel) is still there.
 */
export default function ExternalLink({ href, children, className }: Props) {
  return (
    <a
      className={className ? `external-link ${className}` : "external-link"}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
    >
      {children}
      {/* A word joiner: where a surface lets the link wrap with its sentence
          (a setting's description), the glyph still never starts a line of
          its own. Hidden from the link's name, which stays the words. */}
      <span aria-hidden="true">{"\u2060"}</span>
      <Icon name="external-link" className="external-link-icon" />
    </a>
  );
}
