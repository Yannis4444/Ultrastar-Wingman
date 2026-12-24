import type { RefObject } from "react";
import { headingBefore, useFocusHeir } from "../focus";
import { Icon, type IconName } from "./icons";

interface RowButtonProps {
  icon: IconName;
  /** What it does to whom: "Remove Fry". */
  label: string;
  danger?: boolean;
  /** The caller's own class beside the icon button's. */
  className?: string;
  /** Its own write, or another row's, is under way: a press is ignored. Never
   *  `disabled`, which would drop the keyboard's focus. */
  busy?: boolean;
  onClick: () => void;
  /** The text field that goes on instead of another row: the search the row
   *  was found with. */
  field?: RefObject<HTMLInputElement | null>;
}

/**
 * The icon button at the end of a row that leaves the list with its own press:
 * a member removed, a match added, a comment deleted. The keyboard goes on
 * where the reader was: the next row's button, else the previous one's, else
 * the list's heading.
 */
export default function RowButton({
  icon,
  label,
  danger = false,
  className = "",
  busy = false,
  onClick,
  field,
}: RowButtonProps) {
  const button = useFocusHeir<HTMLButtonElement>((leaving) => {
    // Only for the keyboard: a finger's tap focuses the button as well, and a
    // focused field would open the phone's own keyboard over the list.
    if (field !== undefined)
      return leaving.matches(":focus-visible") ? [field.current] : [];
    const rows = [
      ...(leaving
        .closest("ul")
        ?.querySelectorAll<HTMLElement>(`[data-row-button="${icon}"]`) ?? []),
    ];
    const at = rows.indexOf(leaving);
    return [
      ...rows.slice(at + 1),
      ...rows.slice(0, at).reverse(),
      headingBefore(leaving),
    ];
  });

  return (
    <button
      ref={button}
      type="button"
      data-row-button={icon}
      className={["icon-button", danger ? "icon-button-danger" : "", className]
        .filter(Boolean)
        .join(" ")}
      aria-label={label}
      aria-busy={busy}
      onClick={() => {
        if (!busy) onClick();
      }}
    >
      <Icon name={icon} />
    </button>
  );
}
