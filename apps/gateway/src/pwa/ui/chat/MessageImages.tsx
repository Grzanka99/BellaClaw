/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import { useEffect, useState } from "hono/jsx/dom";
import type { TMessageImage } from "../../model/Message";
import { strings } from "../../strings";

// The image of a message as a blob: URL; undefined when it has no picture to show (no mediaId,
// gone, or not reachable now). The chat screen supplies it.
export type TImageLoader = (mediaId: string) => Promise<TOption<Blob>>;

// the longest side of an image in a bubble
const MAX_SIZE = 240;

// a decoded picture: its blob: URL and size
type TPicture = { url: string; width: number; height: number };

// image's picture, decoded, so it shows at its size at once: a send's picked file, else the
// server's image; its blob: URL is revoked when the element using it goes. Undefined until decoded
function usePicture(image: TMessageImage, loader: TImageLoader): TOption<TPicture> {
  const [picture, setPicture] = useState<TOption<TPicture>>(undefined);

  useEffect(() => {
    const mediaId = image.mediaId;
    let created: TOption<string>;
    let isGone = false;
    setPicture(undefined);
    let loading: TOption<Promise<TOption<Blob>>>;

    if (image.local !== undefined) {
      loading = Promise.resolve(image.local);
    } else if (mediaId !== undefined) {
      loading = loader(mediaId);
    }

    if (loading !== undefined) {
      void loading.then(async (blob) => {
        if (blob === undefined || isGone) {
          return;
        }

        const url = URL.createObjectURL(blob);
        created = url;
        const probe = new Image();
        probe.src = url;
        await probe.decode().catch(() => undefined);

        if (!isGone && probe.naturalWidth > 0) {
          setPicture({ url, width: probe.naturalWidth, height: probe.naturalHeight });
        }
      });
    }

    return () => {
      isGone = true;

      if (created !== undefined) {
        URL.revokeObjectURL(created);
      }
    };
  }, [image.mediaId, image.local, loader]);

  return picture;
}

// A message's image in its bubble, at most 240 on each side with the picture's proportions; tapping
// it calls onOpen. The plain placeholder while it loads and when it has no picture
export function BubbleImage({
  image,
  loader,
  onOpen,
}: {
  image: TMessageImage;
  loader: TImageLoader;
  // undefined: the image opens nothing, as inside a failed send's bubble
  onOpen: TOption<() => void>;
}) {
  const picture = usePicture(image, loader);

  if (picture === undefined) {
    return <span class="image-placeholder bubble-image" role="img" aria-label={strings.image} />;
  }

  const scale = MAX_SIZE / Math.max(picture.width, picture.height);
  const img = (
    <img
      class="bubble-image"
      src={picture.url}
      alt={strings.image}
      width={Math.round(picture.width * scale)}
      height={Math.round(picture.height * scale)}
    />
  );

  if (onOpen === undefined) {
    return img;
  }

  return (
    <button class="bubble-image-button" type="button" onClick={onOpen}>
      {img}
    </button>
  );
}

// image on the whole screen; a tap closes it with onClose
export function ImageViewer({
  image,
  loader,
  onClose,
}: {
  image: TMessageImage;
  loader: TImageLoader;
  onClose: () => void;
}) {
  const picture = usePicture(image, loader);

  return (
    <button class="image-viewer" type="button" aria-label={strings.action_back} onClick={onClose}>
      {picture !== undefined && <img src={picture.url} alt={strings.image} />}
    </button>
  );
}
