import { useRef, useState } from "react";

import { observeResize } from "../../lib/observeResize";

const END_SLACK_PX = 48;

const nearEnd = (element: HTMLElement) =>
  element.scrollHeight - element.scrollTop - element.clientHeight < END_SLACK_PX;

export function useStickToEnd(startAtEnd: boolean) {
  const scroller = useRef<HTMLDivElement | null>(null);
  const pinned = useRef(startAtEnd);
  const lastTop = useRef(0);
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
      const end = nearEnd(element);
      if (end || element.scrollTop < lastTop.current) pinned.current = end;
      lastTop.current = element.scrollTop;
      setAtEnd(end);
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
