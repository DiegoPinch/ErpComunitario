import { Observable } from 'rxjs';

/** Opens the browser's print dialog for the complete PDF, without a preview modal. */
export function printPdfBlob(blob: Blob): Observable<void> {
  return new Observable<void>(subscriber => {
    const url=URL.createObjectURL(blob);
    const frame=document.createElement('iframe');
    frame.title='Impresión de recibo';
    frame.setAttribute('aria-hidden','true');
    frame.style.cssText='position:fixed;left:-9999px;top:0;width:1px;height:1px;border:0;';
    let requested=false;
    const cleanup=()=>{frame.remove();URL.revokeObjectURL(url);};
    const loadTimeout=setTimeout(()=>{
      subscriber.error(new Error('No se pudo preparar la impresión del recibo. Intente imprimirlo desde el historial.'));
    },30000);
    // Keep the PDF alive while the native print dialog uses it.
    const retention=setTimeout(cleanup,120000);
    frame.onload=()=>{
      if (requested || subscriber.closed) return;
      try {
        if(!frame.contentWindow) throw new Error('No se pudo abrir la impresión');
        clearTimeout(loadTimeout);
        frame.contentWindow.focus();
        frame.contentWindow.print();
        requested=true;
        subscriber.next();subscriber.complete();
      } catch(error) {subscriber.error(error);}
    };
    frame.onerror=()=>subscriber.error(new Error('No se pudo cargar el recibo para imprimir'));
    frame.src=url;
    document.body.appendChild(frame);
    return ()=>{
      clearTimeout(loadTimeout);
      frame.onload=null;frame.onerror=null;
      if(!requested) {clearTimeout(retention);cleanup();}
    };
  });
}
