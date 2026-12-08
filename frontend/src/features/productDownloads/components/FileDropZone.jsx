import { useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import toast from 'react-hot-toast';
import { FILE_RULES, fileProblem } from '../uploadProductFile';

/** Click-or-drop area. Calls onFiles with the files that pass the type and size rules for `kind`. */
const FileDropZone = ({ kind, multiple = false, disabled = false, label, onFiles }) => {
  const inputRef = useRef(null);
  const [over, setOver] = useState(false);
  const { maxMb, extensions } = FILE_RULES[kind];

  const accept = (fileList) => {
    const files = [...(fileList || [])].slice(0, multiple ? undefined : 1);
    const good = files.filter((file) => {
      const problem = fileProblem(kind, file);
      if (problem) toast.error(problem);
      return !problem;
    });
    if (good.length) onFiles(good);
    if (inputRef.current) inputRef.current.value = ''; // so the same file can be picked again
  };

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (!disabled) accept(e.dataTransfer.files); }}
        className={`flex w-full flex-col items-center gap-1 rounded-xl border-2 border-dashed px-4 py-5 text-center transition disabled:cursor-not-allowed disabled:opacity-60 ${
          over ? 'border-primary-500 bg-primary-50' : 'border-slate-200 bg-slate-50 hover:border-primary-400'
        }`}
      >
        <span className="flex items-center gap-2 text-sm font-medium text-slate-700"><Upload size={15} className="text-primary-600" /> {label}</span>
        <span className="text-xs text-slate-500">
          {extensions.map((e) => e.slice(1).toUpperCase()).join(', ')} · up to {maxMb} MB{multiple ? ' each' : ''}
        </span>
      </button>
      <input
        ref={inputRef}
        type="file"
        accept={extensions.join(',')}
        multiple={multiple}
        className="hidden"
        data-kind={kind}
        onChange={(e) => accept(e.target.files)}
      />
    </>
  );
};

export default FileDropZone;
