import { useState, type ImgHTMLAttributes } from "react";
import { ImageOff } from "lucide-react";

/** <img> that shows a neutral icon instead of the browser's broken-image glyph. */
export function SafeImage({ className, alt = "", ...props }: ImgHTMLAttributes<HTMLImageElement>) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span className={`flex items-center justify-center text-text-muted ${className ?? ""}`} role="img" aria-label={alt || "Image could not be displayed"} title="This image can't be displayed (unsupported or damaged file)">
        <ImageOff size={22} />
      </span>
    );
  }
  return <img alt={alt} className={className} onError={() => setFailed(true)} {...props} />;
}
