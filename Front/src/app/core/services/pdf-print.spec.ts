import {vi} from 'vitest';
import {printPdfBlob} from './pdf-print';

describe('Impresión directa de recibos',()=>{
  beforeEach(()=>{
    vi.useFakeTimers();
    vi.spyOn(URL,'createObjectURL').mockReturnValue('blob:recibo-qa');
    vi.spyOn(URL,'revokeObjectURL').mockImplementation(()=>{});
  });
  afterEach(()=>{vi.runOnlyPendingTimers();vi.useRealTimers();vi.restoreAllMocks();});
  it('abre impresión una vez al cargar y conserva el PDF mientras se imprime',()=>{
    const done=vi.fn();
    printPdfBlob(new Blob(['pdf'])).subscribe({next:done});
    const frame=document.querySelector('iframe')!;
    const print=vi.spyOn(frame.contentWindow!,'print').mockImplementation(()=>{});
    vi.spyOn(frame.contentWindow!,'focus').mockImplementation(()=>{});
    expect(print).not.toHaveBeenCalled();
    frame.dispatchEvent(new Event('load'));
    frame.dispatchEvent(new Event('load'));
    expect(print).toHaveBeenCalledTimes(1);expect(done).toHaveBeenCalledTimes(1);
    expect(document.body.contains(frame)).toBe(true);
    vi.advanceTimersByTime(120000);
    expect(document.body.contains(frame)).toBe(false);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:recibo-qa');
  });
  it('notifica un fallo de impresión y libera recursos para poder reintentar',()=>{
    const error=vi.fn();printPdfBlob(new Blob(['pdf'])).subscribe({error});
    const frame=document.querySelector('iframe')!;
    vi.spyOn(frame.contentWindow!,'focus').mockImplementation(()=>{});
    vi.spyOn(frame.contentWindow!,'print').mockImplementation(()=>{throw new Error('Impresión bloqueada');});
    frame.dispatchEvent(new Event('load'));
    expect(error).toHaveBeenCalledTimes(1);expect(document.body.contains(frame)).toBe(false);
  });
  it('una carga que no termina informa el error y no deja el control bloqueado',()=>{
    const error=vi.fn();printPdfBlob(new Blob(['pdf'])).subscribe({error});
    vi.advanceTimersByTime(30000);
    expect(error).toHaveBeenCalledTimes(1);expect(document.querySelector('iframe')).toBeNull();
  });
});
