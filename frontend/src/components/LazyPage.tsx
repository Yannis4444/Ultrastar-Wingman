import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentType,
} from "react";
import { useWingmanEvent } from "../hooks/useWingmanEvents";
import LoadError from "./LoadError";
import Loading from "./Loading";

type PageModule = { default: ComponentType };

interface LazyPageProps {
  /** The page's `import()`. A constant of the caller's module: what it brought
   *  is remembered under it. */
  load: () => Promise<PageModule>;
}

/** The pages whose code is here, so a second visit draws at once. */
const arrived = new Map<LazyPageProps["load"], ComponentType>();

/** Whether a stylesheet never arrived. Chrome keeps an empty one whose rules it
 *  refuses to show, as if it were another site's; every sheet here is ours. */
function isLost({ sheet }: HTMLLinkElement): boolean {
  try {
    return !sheet?.cssRules.length;
  } catch {
    return true;
  }
}

/**
 * Fetches the stylesheets again that did not arrive. The bundler asks for each
 * of a page's stylesheets once and never looks back, so a second `import()`
 * would bring the page without its look.
 */
async function fetchLostStyles(): Promise<void> {
  const links = document.querySelectorAll<HTMLLinkElement>(
    'link[rel="stylesheet"]',
  );
  await Promise.all(
    [...links].filter(isLost).map(
      (lost) =>
        new Promise<void>((resolve, reject) => {
          const again = lost.cloneNode() as HTMLLinkElement;
          again.onload = () => resolve();
          again.onerror = () => reject(new Error(`no ${lost.href}`));
          lost.replaceWith(again);
        }),
    ),
  );
}

/** Whether Wingman hands out the app at all right now. */
async function answers(): Promise<boolean> {
  try {
    return (await fetch("/", { cache: "no-store" })).ok;
  } catch {
    return false;
  }
}

/**
 * A page whose code is fetched when it is first opened. Not `React.lazy`, which
 * keeps a failed `import()` for good and throws it at the whole app: here the
 * page's place says what happened, the tab bar stays, and the code is fetched
 * anew on *Try again* and when the connection is back.
 */
export default function LazyPage({ load }: LazyPageProps) {
  // Wrapped, because a component handed to a setter would be called.
  const [page, setPage] = useState(() => ({ Page: arrived.get(load) }));
  const [failed, setFailed] = useState(false);
  const fetching = useRef(false);
  // The fetch goes on after the reader has left, and then the page they are on
  // by now is not this one's to reload.
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  /** `pressed`: the reader asked. Where Wingman answers and the code still does
   *  not come, it was replaced by another version's (or the browser keeps the
   *  failure), and only a reload finds it. */
  const fetchPage = useCallback(
    async (again: boolean, pressed: boolean) => {
      if (fetching.current) return;
      fetching.current = true;
      try {
        if (again) await fetchLostStyles();
        const { default: Page } = await load();
        arrived.set(load, Page);
        setPage({ Page });
      } catch {
        setFailed(true);
        if (pressed && (await answers()) && here.current)
          window.location.reload();
      } finally {
        fetching.current = false;
      }
    },
    [load],
  );

  const { Page } = page;
  useEffect(() => {
    if (Page === undefined) void fetchPage(false, false);
  }, [Page, fetchPage]);
  useWingmanEvent("server.ready", () => {
    if (failed && Page === undefined) void fetchPage(true, false);
  });

  if (Page !== undefined) return <Page />;
  if (!failed) return <Loading />;
  return (
    <LoadError
      className="app-load-error"
      message="Could not load this page. Check that Wingman is running, then try again."
      onRetry={() => void fetchPage(true, true)}
    />
  );
}
