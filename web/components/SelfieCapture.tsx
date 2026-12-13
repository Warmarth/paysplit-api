"use client";
import { Camera, RotateCcw, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Alert, Button } from "./ui";

/** Liveness selfie: live camera capture, with an accessible file-upload fallback. Returns a JPEG data URL. */
export default function SelfieCapture({ value, onChange }: { value: string | null; onChange: (dataUrl: string | null) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => () => stream?.getTracks().forEach((t) => t.stop()), [stream]);

  async function start() {
    setErr(null);
    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: 640, height: 640 }, audio: false });
      setStream(mediaStream);
      requestAnimationFrame(() => { if (video.current) { video.current.srcObject = mediaStream; video.current.play(); } });
    } catch {
      setErr("We couldn't open your camera. Allow camera access in your browser, or upload a clear, recent photo instead.");
    }
  }

  function capture() {
    const videoEl = video.current;
    if (!videoEl) return;
    const size = Math.min(videoEl.videoWidth, videoEl.videoHeight);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = Math.min(size, 640);
    canvas.getContext("2d")!.drawImage(videoEl, (videoEl.videoWidth - size) / 2, (videoEl.videoHeight - size) / 2, size, size, 0, 0, canvas.width, canvas.height);
    onChange(canvas.toDataURL("image/jpeg", 0.9));
    stream?.getTracks().forEach((t) => t.stop());
    setStream(null);
  }

  function upload(file?: File) {
    if (!file) return;
    if (!/^image\/(jpeg|png)$/.test(file.type)) return setErr("Use a JPEG or PNG photo.");
    if (file.size > 4 * 1024 * 1024) return setErr("That photo is over 4 MB. Try a smaller one.");
    const reader = new FileReader();
    reader.onload = () => onChange(String(reader.result));
    reader.readAsDataURL(file);
  }

  return (
    <div className="space-y-3">
      <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
        <li>Face the camera in good light, with your whole face in the frame.</li>
        <li>Remove glasses, hats or masks. Only you should be in the picture.</li>
      </ul>
      {err && <Alert tone="warn">{err}</Alert>}
      <div className="grid aspect-square w-full max-w-xs place-items-center overflow-hidden rounded-2xl border border-line bg-canvas">
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={value} alt="Your selfie preview" className="h-full w-full object-cover" />
        ) : stream ? (
          <video ref={video} playsInline muted aria-label="Camera preview" className="h-full w-full -scale-x-100 object-cover" />
        ) : (
          <Camera className="h-10 w-10 text-muted" aria-hidden />
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {value ? (
          <Button type="button" variant="secondary" onClick={() => onChange(null)}><RotateCcw className="h-4 w-4" aria-hidden /> Retake</Button>
        ) : stream ? (
          <Button type="button" onClick={capture}><Camera className="h-4 w-4" aria-hidden /> Take photo</Button>
        ) : (
          <Button type="button" onClick={start}><Camera className="h-4 w-4" aria-hidden /> Open camera</Button>
        )}
        {!value && (
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-line bg-white px-4 py-2.5 text-sm font-medium hover:bg-canvas focus-within:outline focus-within:outline-3 focus-within:outline-brand-500">
            <Upload className="h-4 w-4" aria-hidden /> Upload photo
            <input type="file" accept="image/jpeg,image/png" className="sr-only" onChange={(e) => upload(e.target.files?.[0])} />
          </label>
        )}
      </div>
    </div>
  );
}
