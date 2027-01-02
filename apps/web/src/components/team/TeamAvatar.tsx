import { cn } from "../../lib/utils";
import { projectIconColorClassName } from "../../projectIconColors";
import { deriveProjectIdentity } from "../../projectIdentity";

export function TeamMemberAvatar({
  name,
  size = "default",
}: {
  readonly name: string;
  readonly size?: "default" | "sm";
}) {
  const { color } = deriveProjectIdentity(name);
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full bg-current/14 font-semibold uppercase select-none",
        size === "sm" ? "size-5 text-3xs" : "size-7 text-xs",
        projectIconColorClassName(color),
      )}
    >
      {Array.from(name)[0]}
    </span>
  );
}
