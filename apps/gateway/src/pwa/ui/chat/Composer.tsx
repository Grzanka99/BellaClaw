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
// the last pick was refused above them, and the send button, which an empty box leaves out. Its box floats over the conversation as frosted
// glass. A draft starting with "!" offers the commands palette, and a recognised command its usage
// and choices. An "@" starting a word offers the matching mentions; a known mention shows in the
// primary colour. The field grows to five lines, then scrolls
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
  const field = useRef<HTMLTextAreaElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  // the text last typed: a draft put in from outside (a pick, a cleared box after sending) gets the
  // cursor at its end
  const [typed] = useState({ text: draft });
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
      element.setSelectionRange(draft.length, draft.length);
    }

    if (element !== null && mirror.current !== null) {
      mirror.current.scrollTop = element.scrollTop;
    }
  }, [draft]);

  let boxClasses = "composer-box";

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
      <div class="composer-row">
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
          {attachments.length > 0 && (
            <div class="composer-attachments">
              {attachments.map((image, index) => (
                <AttachmentPreview image={image} onRemove={() => onRemoveAttachment(index)} />
              ))}
            </div>
          )}
          {attachmentRefusal !== undefined && (
            <p class="composer-refusal">{REFUSALS[attachmentRefusal]}</p>
          )}
          <div class="composer-line">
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
                {marked}
                {"​"}
              </div>
              <textarea
                ref={field}
                class="composer-input"
                rows={1}
                value={draft}
                placeholder={placeholder}
                aria-label={placeholder}
                onInput={(event: InputEvent) => {
                  if (event.currentTarget instanceof HTMLTextAreaElement) {
                    typed.text = event.currentTarget.value;
                    onDraftChange(event.currentTarget.value);
                  }
                }}
                onScroll={(event: Event) => {
                  if (
                    event.currentTarget instanceof HTMLTextAreaElement &&
                    mirror.current !== null
                  ) {
                    mirror.current.scrollTop = event.currentTarget.scrollTop;
                  }
                }}
              />
            </div>
          </div>
        </div>
        {!isEmpty && (
          <button
            class="send-button"
            type="button"
            disabled={!canSend}
            aria-label={strings.action_send}
            title={strings.action_send}
            onMouseDown={keepFocus}
            onClick={onSend}
          >
            <Icon name="send" filled={true} />
          </button>
        )}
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
