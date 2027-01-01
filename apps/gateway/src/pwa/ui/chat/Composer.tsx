/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import type { Child } from "hono/jsx";
import { useEffect, useLayoutEffect, useRef, useState } from "hono/jsx/dom";
import type { TCommandEntry } from "../../model/Commands";
import type { TMention } from "../../model/Mentions";
import { EImageRefusal, type TPickedImage } from "../../model/Message";
import { strings } from "../../strings";
import { IconButton } from "../components/Buttons";
import { Icon } from "../components/Icon";
import { CommandHints, CommandPalette, commandComposerState, keepFocus } from "./CommandComposer";
import {
  MentionPicker,
  mentionPickerState,
  mentionSpans,
  pickMention,
  spannedText,
} from "./MentionComposer";

// the types the server takes, as the file picker offers them
const IMAGE_TYPES = "image/jpeg,image/png,image/webp,image/gif";

const REFUSALS: Record<EImageRefusal, string> = {
  [EImageRefusal.TooLarge]: strings.error_image_too_large,
  [EImageRefusal.UnsupportedType]: strings.error_image_type,
  [EImageRefusal.TooMany]: strings.error_image_count,
};

type TComposerProps = {
  draft: string;
  commands: TCommandEntry[];
  mentions: TMention[];
  placeholder: string;
  attachments: TPickedImage[];
  attachmentRefusal: TOption<EImageRefusal>;
  canSend: boolean;
  onDraftChange: (text: string) => void;
  onAttach: (files: Blob[]) => void;
  onRemoveAttachment: (index: number) => void;
  onSend: () => void;
};

// The message box: attach button, text, the picked images in a row that scrolls sideways and why
// the last pick was refused above them, and the send button beside it. Empty, the box is round
// toward the edge and tight toward the button, and the button is off; with something to send both
// turn round and the button turns primary, its arrow popping in. The box floats over the
// conversation as frosted glass, ringed in the primary colour while it has focus. A draft starting with "!" offers the commands palette, and a recognised command its usage
// and choices. An "@" starting a word offers the matching mentions; a known mention shows in the
// primary colour. The field grows to five lines, then scrolls. It is a contenteditable, not a
// textarea: iOS offers Paste for a copied photo only in rich text. Pasted images are attached
export function Composer({
  draft,
  commands,
  mentions,
  placeholder,
  attachments,
  attachmentRefusal,
  canSend,
  onDraftChange,
  onAttach,
  onRemoveAttachment,
  onSend,
}: TComposerProps) {
  const field = useRef<HTMLDivElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  // the text the field holds: a draft put in from outside (a pick, a cleared box after sending) gets
  // the cursor at its end
  const [typed] = useState({ text: "" });
  const isEmpty = draft === "" && attachments.length === 0;
  const command = commandComposerState(draft, commands);
  const mentionPicker = mentionPickerState(draft, mentions);
  let marked: Child[];

  if (command.kind === "recognised") {
    const space = draft.search(/\s/);
    let end = draft.length;

    if (space >= 0) {
      end = space;
    }

    marked = [<span class="composer-mark">{draft.slice(0, end)}</span>, draft.slice(end)];
  } else {
    marked = spannedText(draft, mentionSpans(draft, mentions), (part) => (
      <span class="composer-mark">{part}</span>
    ));
  }

  useLayoutEffect(() => {
    const element = field.current;

    if (element !== null && draft !== typed.text) {
      typed.text = draft;
      writeField(element, draft);
    }

    if (element !== null && mirror.current !== null) {
      mirror.current.scrollTop = element.scrollTop;
    }
  }, [draft]);

  const onType = () => {
    if (field.current !== null) {
      typed.text = fieldText(field.current);
      onDraftChange(typed.text);
    }
  };

  let boxClasses = "composer-box";
  let rowClasses = "composer-row";

  if (!isEmpty) {
    rowClasses += " typing";
  }

  if (command.kind === "recognised") {
    boxClasses += " recognised";
  }

  return (
    <div class="composer-content">
      {command.kind === "recognised" && (
        <CommandHints
          recognised={command}
          onChoice={(choice) => {
            if (/\s$/.test(draft)) {
              onDraftChange(`${draft}${choice} `);
            } else {
              onDraftChange(`${draft} ${choice} `);
            }
          }}
        />
      )}
      <div class={rowClasses}>
        <div class={boxClasses}>
          {command.kind === "palette" && (
            <CommandPalette
              palette={command}
              onPick={(entry) => onDraftChange(`!${entry.name} `)}
            />
          )}
          {mentionPicker !== undefined && (
            <MentionPicker
              picker={mentionPicker}
              onPick={(mention) => onDraftChange(pickMention(draft, mentionPicker, mention))}
            />
          )}
          {/* keyed, so the images' row never takes the text's place and rebuilds the field */}
          {attachments.length > 0 && (
            <div key="attachments" class="composer-attachments">
              {attachments.map((image, index) => (
                <AttachmentPreview image={image} onRemove={() => onRemoveAttachment(index)} />
              ))}
            </div>
          )}
          {attachmentRefusal !== undefined && (
            <p class="composer-refusal">{REFUSALS[attachmentRefusal]}</p>
          )}
          <div key="line" class="composer-line">
            {command.kind === "recognised" && (
              <span class="composer-lead">
                <Icon name="terminal" />
              </span>
            )}
            {command.kind !== "recognised" && (
              <IconButton
                icon="add"
                label={strings.action_attach_image}
                onClick={() => picker.current?.click()}
              />
            )}
            <div class="composer-field">
              <div ref={mirror} class="composer-mirror" aria-hidden="true">
                {draft === "" && <span class="composer-placeholder">{placeholder}</span>}
                {marked}
                {"​"}
              </div>
              {/* biome-ignore lint/a11y/useSemanticElements: a textarea takes no pasted photo on iOS */}
              <div
                ref={field}
                class="composer-input"
                contenteditable={true}
                role="textbox"
                tabIndex={0}
                aria-multiline="true"
                aria-label={placeholder}
                autocapitalize="sentences"
                onInput={onType}
                onBeforeInput={(event: InputEvent) => {
                  if (event.inputType === "insertParagraph") {
                    event.preventDefault();
                    document.execCommand("insertLineBreak");
                  } else if (
                    event.inputType.startsWith("format") ||
                    event.inputType === "insertFromDrop"
                  ) {
                    event.preventDefault();
                  }
                }}
                onPaste={(event: ClipboardEvent) => {
                  event.preventDefault();
                  const files = Array.from(event.clipboardData?.files ?? []);

                  if (files.length > 0) {
                    onAttach(files);
                  } else {
                    insertText(event.clipboardData?.getData("text/plain") ?? "");
                  }
                }}
                onScroll={(event: Event) => {
                  if (event.currentTarget instanceof HTMLElement && mirror.current !== null) {
                    mirror.current.scrollTop = event.currentTarget.scrollTop;
                  }
                }}
              />
            </div>
          </div>
        </div>
        <button
          class="send-button"
          type="button"
          disabled={isEmpty || !canSend}
          aria-label={strings.action_send}
          title={strings.action_send}
          onMouseDown={keepFocus}
          onClick={onSend}
        >
          <Icon name="arrow_upward" />
        </button>
      </div>
      <input
        ref={picker}
        class="composer-picker"
        type="file"
        accept={IMAGE_TYPES}
        multiple={true}
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event: Event) => {
          const input = event.currentTarget;

          if (input instanceof HTMLInputElement) {
            const files = Array.from(input.files ?? []);
            // the same file can be picked again
            input.value = "";

            if (files.length > 0) {
              onAttach(files);
            }
          }
        }}
      />
    </div>
  );
}

// The field's text. A browser ends a last line that is empty with one line break more than it has
function fieldText(node: Node): string {
  let text = "";
  const walker = document.createTreeWalker(node);

  while (walker.nextNode() !== null) {
    if (walker.currentNode instanceof Text) {
      text += walker.currentNode.data;
    } else if (walker.currentNode instanceof HTMLBRElement) {
      text += "\n";
    }
  }

  return text.replace(/\n$/, "");
}

// puts text in the field as fieldText reads it, with the cursor at its end while the field has focus
function writeField(element: HTMLElement, text: string) {
  if (text.endsWith("\n")) {
    element.textContent = `${text}\n`;
  } else {
    element.textContent = text;
  }

  if (document.activeElement === element) {
    getSelection()?.collapse(element.firstChild ?? element, text.length);
  }
}

// types text at the cursor, so it can be undone
function insertText(text: string) {
  text.split(/\r?\n/).forEach((line, index) => {
    if (index > 0) {
      document.execCommand("insertLineBreak");
    }

    if (line !== "") {
      document.execCommand("insertText", false, line);
    }
  });
}

// the picked image, shown from a blob: URL revoked when it goes, with its remove button
function AttachmentPreview({ image, onRemove }: { image: TPickedImage; onRemove: () => void }) {
  const [url, setUrl] = useState<TOption<string>>(undefined);

  useEffect(() => {
    const created = URL.createObjectURL(image.file);
    setUrl(created);

    return () => {
      URL.revokeObjectURL(created);
    };
  }, [image.file]);

  return (
    <div class="composer-attachment">
      {url === undefined && <span class="image-placeholder attachment-image" />}
      {url !== undefined && <img class="attachment-image" src={url} alt={strings.attached_image} />}
      <button
        class="attachment-remove"
        type="button"
        aria-label={strings.action_remove_image}
        title={strings.action_remove_image}
        onClick={onRemove}
      >
        <Icon name="close" />
      </button>
    </div>
  );
}
