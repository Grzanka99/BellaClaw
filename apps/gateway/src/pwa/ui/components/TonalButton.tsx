/** @jsxImportSource hono/jsx/dom */

type TTonalButtonProps = {
  text: string;
  onClick?: () => void;
  enabled?: boolean;
};

// A 48 px tonal button, as at a row's end; its corners tighten while pressed
export function TonalButton({ text, onClick, enabled }: TTonalButtonProps) {
  return (
    <button class="tonal-button" type="button" disabled={enabled === false} onClick={onClick}>
      {text}
    </button>
  );
}
