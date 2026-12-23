import { useRef, useState } from "react";

import { observeResize } from "../../lib/observeResize";

const END_SLACK_PX = 48;

const nearEnd = (element: HTMLElement) =>
  element.scrollHeight - element.scrollTop - element.clientHeight < END_SLACK_PX;

export function useStickToEnd(startAtEnd: boolean) {
  const scroller = useRef<HTMLDivElement | null>(null);
  const pinned = useRef(startAtEnd);
  const [atEnd, setAtEnd] = useState(true);
  const attach = (element: HTMLDivElement) => {
    scroller.current = element;
    const watched = [element, ...element.children];
    const stop = observeResize(watched, () => {
      if (pinned.current) element.scrollTop = element.scrollHeight;
      setAtEnd(nearEnd(element));
    });
    return () => {
      stop();
      scroller.current = null;
    };
  };
  return {
    attach,
    atEnd,
    onScroll: () => {
      const element = scroller.current;
      if (element === null) return;
      pinned.current = nearEnd(element);
      setAtEnd(pinned.current);
    },
    release: () => {
      pinned.current = false;
    },
    scrollToEnd: () => {
      const element = scroller.current;
      pinned.current = true;
      if (element !== null) element.scrollTop = element.scrollHeight;
      setAtEnd(true);
    },
  };
}
