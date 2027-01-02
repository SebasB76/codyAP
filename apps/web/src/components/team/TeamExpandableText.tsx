import { T } from "gt-react";
import { useState } from "react";

import { cn } from "../../lib/utils";
import ChatMarkdown from "../ChatMarkdown";
import { InlineButton } from "../ui/button";
import { isLongAnswer } from "./team.logic";

export function TeamExpandableText({
  text,
  lineBreaks = false,
  onExpand,
}: {
  readonly text: string;
  readonly lineBreaks?: boolean;
  readonly onExpand: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const long = isLongAnswer(text);
  return (
    <>
      <div className={cn(long && !expanded && "max-h-36 overflow-hidden mask-b-from-50%")}>
        <ChatMarkdown text={text} cwd={undefined} lineBreaks={lineBreaks} />
      </div>
      {long ? (
        <p className="mt-1.5 text-xs">
          <InlineButton
            tone="muted"
            touchTarget="padded"
            aria-expanded={expanded}
            onClick={() => {
              onExpand();
              setExpanded(!expanded);
            }}
          >
            {expanded ? <T>Show less</T> : <T>Read the whole answer</T>}
          </InlineButton>
        </p>
      ) : null}
    </>
  );
}
