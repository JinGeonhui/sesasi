import { useEffect, useRef, type ReactNode } from 'react';
export default function NoteDialog({ children, label, busy, className='', onClose }: { children:ReactNode;label:string;busy:boolean;className?:string;onClose:()=>void }) {
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const dialog=ref.current;dialog?.showModal();return()=>dialog?.close();},[]);
 return <dialog ref={ref} className={`wn-dialog ${className}`} aria-labelledby={label} onCancel={e=>{e.preventDefault();if(!busy)onClose();}}>{children}</dialog>;
}
