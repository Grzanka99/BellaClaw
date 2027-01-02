/** @jsxImportSource hono/jsx/dom */

export function SectionHeader({ text }: { text: string }) {
  return <h2 class="section-header">{text}</h2>;
}

// Material's horizontal divider
export function Divider() {
  return <hr class="divider" />;
}
