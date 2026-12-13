// The control room for a herdr-spec-kit run. `hsk mod install` links this folder into Herdr.

import { View, div } from "gpui-kit";
import { theme } from "herdr";

export default class ControlRoom extends View {
  render() {
    const t = theme();
    return div().size_full().bg(t.surface).p(10).text_size(13).text_color(t.muted)
      .child("Control room");
  }
}
