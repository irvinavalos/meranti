import { useEffect, useState } from "react";
import { api } from "./api";
import { typeOf } from "./editor/figure";

/** What the window can draw. */
export const IS_PICTURE = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;

const bytes = (n: number) => (n < 1000 ? `${n} B` : n < 1e6 ? `${Math.round(n / 1000)} kB` : `${(n / 1e6).toFixed(1)} MB`);

interface Props {
  path: string;
  /** Changes whenever files on disk did. */
  version?: unknown;
  /** Only the picture, to choose it from a list. */
  small?: boolean;
}

export function Picture({ path, version, small }: Props) {
  const [shown, setShown] = useState<{ url: string; size: number } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [pixels, setPixels] = useState<{ width: number; height: number } | null>(null);
  const [full, setFull] = useState(false);

  useEffect(() => {
    let gone = false;
    let url: string | null = null;
    api.readBinary(path).then(
      (data) => {
        if (gone) return;
        url = URL.createObjectURL(new Blob([data], { type: typeOf(path) }));
        setShown({ url, size: data.byteLength });
        setFailed(null);
      },
      (e) => !gone && setFailed(String(e)),
    );
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [path, version]);

  return (
    <div className={"picture" + (full ? " full" : "") + (small ? " small" : "")}>
      {failed ? (
        <p className="empty">{failed}</p>
      ) : (
        <div className="picture-area" tabIndex={small ? undefined : 0}>
          {shown && (
            <img
              src={shown.url}
              alt={path}
              title={small ? undefined : full ? "Click to fit it in the pane" : "Click for its real size"}
              onClick={() => setFull(!full)}
              onLoad={(e) => setPixels({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })}
              onError={() => setFailed("This picture can't be shown.")}
            />
          )}
        </div>
      )}
      {!small && !failed && shown && (
        <p className="note">
          {path} · {pixels ? `${pixels.width} × ${pixels.height} pixels · ` : ""}{bytes(shown.size)}
        </p>
      )}
    </div>
  );
}
