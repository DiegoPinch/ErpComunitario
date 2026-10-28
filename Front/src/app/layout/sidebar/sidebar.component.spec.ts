import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { vi } from 'vitest';
import { SidebarComponent } from './sidebar.component';
import { AuthService } from '../../core/services/auth.service';
import { ConfirmService } from '../../shared/components/confirm-dialog/confirm.service';

@Component({ template: '' })
class EmptyPage {}

describe('Navegación del menú', () => {
    const auth = { getRole: vi.fn(), getBoardRole: vi.fn(), logout: vi.fn() };
    const confirm = { confirm: vi.fn() };

    beforeEach(() => {
        vi.clearAllMocks();
        auth.getRole.mockReturnValue('admin');
        auth.getBoardRole.mockReturnValue('');
        TestBed.configureTestingModule({
            imports: [SidebarComponent],
            providers: [provideRouter([{ path: '**', component: EmptyPage }]),
                { provide: AuthService, useValue: auth },
                { provide: ConfirmService, useValue: confirm }]
        });
    });

    function create() {
        const fixture = TestBed.createComponent(SidebarComponent);
        fixture.detectChanges();
        return { fixture, component: fixture.componentInstance, router: TestBed.inject(Router) };
    }

    it('permite abrir socios y lecturas con un solo enlace', () => {
        const { fixture } = create();
        expect(fixture.nativeElement.querySelector('a[href="/layout/usuarios"]').textContent).toContain('Socios');
        expect(fixture.nativeElement.querySelector('a[href="/layout/ingreso-lecturas"]').textContent).toContain('Registrar lecturas');
        expect(fixture.nativeElement.querySelector('a[href="/layout/usuarios-retirados"]')).toBeNull();
    });

    it('busca por nombres anteriores, tareas y acentos', () => {
        const { fixture, component } = create();
        const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
        input.value = 'facturas emitidas';
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('.search-result').textContent).toContain('Cobrar facturas');
        component.searchTerm = 'administración';
        expect(component.searchResults.map(result => result.item.routerLink[0])).toEqual(['/layout/directiva']);
        component.searchTerm = 'retirados';
        expect(component.searchResults[0].item.routerLink[0]).toBe('/layout/usuarios');
    });

    it('no expone módulos restringidos al buscar como secretario', () => {
        auth.getRole.mockReturnValue('board'); auth.getBoardRole.mockReturnValue('SECRETARIO');
        const { component } = create();
        component.searchTerm = 'cobrar'; expect(component.searchResults).toHaveLength(0);
        component.searchTerm = 'accesos'; expect(component.searchResults).toHaveLength(0);
        component.searchTerm = 'lecturas'; expect(component.searchResults).toHaveLength(1);
    });

    it('conserva Socios activo en Retirados incluso con parámetros', async () => {
        const { fixture, router } = create();
        await router.navigateByUrl('/layout/usuarios-retirados?buscar=Ana'); fixture.detectChanges();
        const link = fixture.nativeElement.querySelector('a[href="/layout/usuarios"]');
        expect(link.getAttribute('aria-current')).toBe('page');
        expect(link.classList.contains('active')).toBe(true);
    });

    it('abre la sección actual al entrar directamente y la actualiza al navegar', async () => {
        await TestBed.inject(Router).navigateByUrl('/layout/reuniones/asistencia/12');
        const { fixture, router, component } = create();
        expect(component.expandedMenu).toBe('junta');
        component.searchTerm = 'directiva';
        await router.navigateByUrl('/layout/directiva/7'); fixture.detectChanges();
        expect(component.searchTerm).toBe(''); expect(component.expandedMenu).toBe('junta');
        expect(fixture.nativeElement.querySelector('a[href="/layout/directiva"]').getAttribute('aria-current')).toBe('page');
        expect(fixture.nativeElement.querySelector('#submenu-junta').hidden).toBe(false);
    });

    it('muestra búsqueda vacía y permite volver al menú sin perder la sección', async () => {
        const { fixture, component, router } = create();
        await router.navigateByUrl('/layout/anticipos');
        component.searchTerm = 'zzzz'; fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('.search-empty').textContent).toContain('No hay opciones');
        fixture.nativeElement.querySelector('.back-to-menu').click(); fixture.detectChanges();
        expect(component.searchTerm).toBe(''); expect(component.expandedMenu).toBe('facturacion');
        expect(fixture.nativeElement.querySelector('a[href="/layout/anticipos"]').getAttribute('aria-current')).toBe('page');
    });

    it('mantiene la confirmación para cerrar sesión, también durante la búsqueda', () => {
        const { fixture } = create();
        const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
        input.value = 'cobrar'; input.dispatchEvent(new Event('input')); fixture.detectChanges();
        fixture.nativeElement.querySelector('.logout').click();
        expect(auth.logout).not.toHaveBeenCalled();
        confirm.confirm.mock.calls[0][0].accept();
        expect(auth.logout).toHaveBeenCalledTimes(1);
    });

    it('cierra la búsqueda aunque se elija la pantalla que ya está abierta', async () => {
        const { fixture, component, router } = create();
        await router.navigateByUrl('/layout/facturas');
        const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
        input.value = 'cobrar facturas'; input.dispatchEvent(new Event('input')); fixture.detectChanges();
        fixture.nativeElement.querySelector('.search-result').click();
        await fixture.whenStable();
        expect(component.searchTerm).toBe(''); expect(component.expandedMenu).toBe('facturacion');
    });

    it('agrupa cada opción trasladada una sola vez en su nueva sección', () => {
        const { component } = create();
        const destinations = component.items.flatMap(section => (section.items || [section]).map(item => item.routerLink[0]));
        expect(new Set(destinations).size).toBe(destinations.length);
        const sectionOf = (path: string) => component.items.find(section => section.items?.some(item => item.routerLink[0] === '/layout/' + path))?.id;
        expect(sectionOf('anticipos')).toBe('facturacion');
        expect(sectionOf('categorias-egresos')).toBe('caja');
        expect(sectionOf('directiva')).toBe('junta');
        expect(sectionOf('tarifas')).toBe('tarifas');
        expect(sectionOf('rubros-adicionales')).toBe('tarifas');
        expect(sectionOf('respaldos')).toBe('sistema');
        expect(sectionOf('configuracion/usuarios-sistema')).toBe('sistema');
    });

    it.each([
        ['admin', '', 'dashboard,usuarios,medidores,asignar-medidores,ingreso-lecturas,facturas,convenios,anticipos,estado-caja,registro-egresos,ingresos-extra,cuentas-bancarias,cortes-caja,categorias-egresos,tarifas,rubros-adicionales,reuniones,configuracion/multas,directiva,inventario,reportes,reportes-financieros,configuracion/usuarios-sistema,respaldos'],
        ['board', 'PRESIDENTE', 'dashboard,usuarios,medidores,asignar-medidores,reuniones,configuracion/multas,tarifas,categorias-egresos,directiva,inventario,reportes,reportes-financieros,respaldos'],
        ['board', 'TESORERO', 'dashboard,ingreso-lecturas,facturas,convenios,anticipos,estado-caja,registro-egresos,ingresos-extra,cuentas-bancarias,cortes-caja,rubros-adicionales,reportes,reportes-financieros'],
        ['board', 'SECRETARIO', 'usuarios,medidores,asignar-medidores,ingreso-lecturas,reuniones,configuracion/multas'],
        ['board', 'VOCAL', 'dashboard,usuarios,medidores,asignar-medidores,reuniones,configuracion/multas,reportes,reportes-financieros'],
        ['user', '', 'dashboard']
    ])('conserva exactamente los accesos anteriores de %s / %s', (role, boardRole, expected) => {
        auth.getRole.mockReturnValue(role); auth.getBoardRole.mockReturnValue(boardRole);
        const { component } = create();
        const paths = component.items.flatMap(section => (section.items || [section]).map(item => item.routerLink[0]));
        expect(paths.sort()).toEqual(expected.split(',').map(path => '/layout/' + path).sort());
        expect(component.items.some(section => section.items?.length === 0)).toBe(false);
    });

    it('nombra el destino concreto cuando el rol solo tiene una opción en la sección', () => {
        auth.getRole.mockReturnValue('board'); auth.getBoardRole.mockReturnValue('PRESIDENTE');
        const { component } = create();
        expect(component.items.find(item => item.routerLink?.[0] === '/layout/categorias-egresos')?.label).toBe('Tipos de gastos');
        expect(component.items.find(item => item.routerLink?.[0] === '/layout/tarifas')?.label).toBe('Tarifas de agua');
        expect(component.items.find(item => item.routerLink?.[0] === '/layout/respaldos')?.label).toBe('Copias de seguridad');
    });
});
