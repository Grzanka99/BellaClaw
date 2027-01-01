// The browser checks a tapped radio or switch at once, and the renderer skips a checked prop that did
// not change. Put the control, and its radio group, back as last rendered: the renderer mirrors
// checked into the attribute, so defaultChecked holds it. A change the caller refuses can then be
// tried again; an accepted one comes back checked with the next render
export function keepRendered(event: Event) {
  const input = event.currentTarget;

  if (!(input instanceof HTMLInputElement)) {
    return;
  }

  if (input.type === "radio") {
    for (const radio of input.ownerDocument.getElementsByName(input.name)) {
      if (radio instanceof HTMLInputElement) {
        radio.checked = radio.defaultChecked;
      }
    }
  } else {
    input.checked = input.defaultChecked;
  }
}
