import { createContext, useContext, useEffect, useId, useRef, useState } from 'react';
import { ImagePlus } from 'lucide-react';
import { sessionHeaders } from './session';

export const PhotoActor = createContext('');
declare const __PHOTO_LIMIT_MB__: number;
export const photoLimitMB = __PHOTO_LIMIT_MB__;
export const maxPhoto = photoLimitMB * 1024 * 1024;
export const photoTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
export const photoError = `Choose a JPG, PNG, GIF, or WebP photo up to ${photoLimitMB} MB.`;

export function photoData(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the photo.'));
    reader.readAsDataURL(file);
  });
}

export function photoPayload(photo: File | null | undefined) {
  return photo ? photoData(photo) : photo;
}

export function usePhotoUrl(url?: string) {
  const actor = useContext(PhotoActor);
  const upload = url?.startsWith('/uploads/');
  const authorization = !actor && upload ? sessionHeaders()?.Authorization : undefined;
  const [photo, setPhoto] = useState<{ source: string; objectUrl: string }>();
  useEffect(() => {
    if (!url || !authorization) return;
    const controller = new AbortController();
    let objectUrl: string | undefined;
    fetch(url, { headers: { Authorization: authorization }, signal: controller.signal }).then((response) => {
      if (response.ok) return response.blob();
    }).then((blob) => {
      if (!blob || controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob);
      setPhoto({ source: url, objectUrl });
    }).catch(() => {});
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url, authorization]);
  if (authorization) return photo?.source === url ? photo?.objectUrl : undefined;
  return upload && actor ? `${url}?as=${encodeURIComponent(actor)}` : url;
}

export function PhotoField({ label, current, photo, onChange }: {
  label: string; current?: string; photo?: File | null; onChange: (next: File | null | undefined) => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const stored = usePhotoUrl(current);
  useEffect(() => {
    if (!photo) { setPreview(''); return; }
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);
  const displayed = photo === null ? undefined : photo ? preview : stored;
  return <div className="photo-field">
    <label htmlFor={id}>{label}</label>
    <div className="photo-input">
      {displayed && <img src={displayed} alt={`${label} preview`} referrerPolicy="no-referrer" onError={photo ? () => {
        setError('Could not open the photo.');
        onChange(undefined);
        if (input.current) input.current.value = '';
      } : undefined} />}
      <label className="checkin-upload"><ImagePlus size={16} /><span>{displayed ? 'Change photo' : 'Choose photo'}</span>
        <input ref={input} id={id} name="photo" type="file" accept={photoTypes.join(',')} aria-label={label} onChange={(event) => {
          const file = event.target.files?.[0];
          if (!file) return;
          if (!photoTypes.includes(file.type) || !file.size || file.size > maxPhoto) {
            setError(photoError);
            event.target.value = '';
            return;
          }
          setError('');
          onChange(file);
        }} />
      </label>
      {(photo || (current && photo !== null)) && <button type="button" className="button outline small" onClick={() => {
        onChange(current ? null : undefined);
        setError('');
        if (input.current) input.current.value = '';
      }}>Remove photo</button>}
    </div>
    {error && <p className="error" role="alert">{error}</p>}
  </div>;
}
