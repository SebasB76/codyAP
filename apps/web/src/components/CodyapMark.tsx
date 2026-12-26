import type { ComponentProps } from "react";

import codyFace from "../assets/cody-face.png";

export function CodyapMark(props: Omit<ComponentProps<"img">, "src" | "alt">) {
  return <img {...props} src={codyFace} alt="" />;
}
