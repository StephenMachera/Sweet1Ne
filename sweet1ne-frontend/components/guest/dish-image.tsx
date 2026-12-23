import Image from "next/image";

/**
 * A dish photo on the QR menu, resized by our own server instead of fetched
 * full-size from Supabase Storage. Uploads can be several MB; the guest's
 * phone only needs a few tens of KB, and each resized copy is cached by
 * Next.js, so Supabase is asked for a given photo about once.
 *
 * Width and height only set the aspect ratio (and stop the layout jumping);
 * the className decides the size on screen, as it did with a plain <img>.
 */
export function DishImage({
  src,
  sizes,
  className,
  priority = false,
}: {
  src: string;
  /** What the browser should assume the on-screen width is, to pick a copy. */
  sizes: string;
  className?: string;
  priority?: boolean;
}) {
  return (
    <Image
      src={src}
      alt=""
      width={640}
      height={640}
      sizes={sizes}
      quality={75}
      priority={priority}
      className={className}
    />
  );
}
