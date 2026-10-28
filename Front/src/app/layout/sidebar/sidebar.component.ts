import { ChangeDetectorRef, Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter } from 'rxjs';
import { MenuItem } from 'primeng/api';
import { AuthService } from '../../core/services/auth.service';
import { ConfirmService } from '../../shared/components/confirm-dialog/confirm.service';

@Component({
    selector: 'app-sidebar',
    templateUrl: './sidebar.component.html',
    styleUrls: ['./sidebar.component.css'],
    imports: [CommonModule, RouterLink]
})
export class SidebarComponent implements OnInit {
    items: MenuItem[] = [];
    expandedMenu: string | null = null;
    searchTerm = '';

    private authService = inject(AuthService);
    private router = inject(Router);
    private confirmService = inject(ConfirmService);
    private destroyRef = inject(DestroyRef);
    private cdr = inject(ChangeDetectorRef);

    // Familiar names remain searchable even when the visible label is simplified.
    private readonly searchAliases: Record<string, string> = {
        '/layout/dashboard': 'dashboard inicio resumen',
        '/layout/usuarios': 'usuarios clientes socios activos retirados retiro reingreso lista',
        '/layout/medidores': 'lista medidores agua consumo riego',
        '/layout/asignar-medidores': 'asignacion asignar vincular medidor socio',
        '/layout/ingreso-lecturas': 'lecturas registrar lectura consumo mes',
        '/layout/facturas': 'facturacion facturas emitidas cobrar cobros pagos recibos imprimir',
        '/layout/convenios': 'cuentas por cobrar deuda historica convenios cuotas',
        '/layout/anticipos': 'anticipo adelantos saldo a favor pagar todo el año aplicar devolver',
        '/layout/registro-egresos': 'egresos gastos salidas pagos proveedores',
        '/layout/estado-caja': 'dashboard caja balance saldo movimientos',
        '/layout/ingresos-extra': 'ingresos extraordinarios otros ingresos',
        '/layout/cuentas-bancarias': 'bancos cuentas bancarias transferencias traspasos',
        '/layout/cortes-caja': 'cortes contables cierre cierres informe periodo arqueo',
        '/layout/rubros-adicionales': 'rubros adicionales definir cargos conceptos',
        '/layout/reuniones': 'reuniones sesiones asistencia asistencias faltas atrasos actas',
        '/layout/configuracion/multas': 'configurar multas faltas atrasos valores',
        '/layout/tarifas': 'tarifas precios agua basico consumo riego',
        '/layout/categorias-egresos': 'categorias egresos tipos gastos',
        '/layout/directiva': 'directivas administracion administraciones periodo presidente tesorero secretario',
        '/layout/configuracion/usuarios-sistema': 'usuarios del sistema acceso roles permisos contraseña',
        '/layout/inventario': 'administrar inventario bienes materiales herramientas kardex',
        '/layout/reportes': 'reportes general informes socios lecturas consumo',
        '/layout/reportes-financieros': 'reportes financieros informes dinero ingresos egresos',
        '/layout/respaldos': 'seguridad respaldos copia copias seguridad backup restaurar'
    };

    ngOnInit() {
        this.generateMenu();
        this.expandCurrentSection();
        this.router.events.pipe(
            filter(event => event instanceof NavigationEnd),
            takeUntilDestroyed(this.destroyRef)
        ).subscribe(() => {
            this.searchTerm = '';
            this.expandCurrentSection();
            this.cdr.markForCheck();
        });
    }

    toggleSubmenu(item: MenuItem) {
        if (!item.id) return;
        if (this.expandedMenu === item.id) {
            this.expandedMenu = null;
        } else {
            this.expandedMenu = item.id;
        }
    }

    isExpanded(item: MenuItem): boolean {
        return !!item.id && this.expandedMenu === item.id;
    }

    isActive(item: MenuItem): boolean {
        const route = item.routerLink?.[0];
        if (!route) return !!item.items?.some(child => this.isActive(child));
        const options = { paths: 'subset', queryParams: 'ignored', matrixParams: 'ignored', fragment: 'ignored' } as const;
        return this.router.isActive(route, options)
            || (route === '/layout/usuarios' && this.router.isActive('/layout/usuarios-retirados', options));
    }

    private expandCurrentSection() {
        this.expandedMenu = this.items.find(item => item.items && this.isActive(item))?.id ?? null;
    }

    openSearchResult() {
        this.searchTerm = '';
        this.expandCurrentSection();
    }

    get searching(): boolean {
        return this.searchTerm.trim().length > 0;
    }

    get searchResults(): { item: MenuItem; section: string }[] {
        const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        const terms = normalize(this.searchTerm).trim().split(/\s+/);
        return this.items.flatMap(parent => (parent.items || [parent]).map(item => ({
            item, section: parent.items ? parent.label || '' : ''
        }))).filter(({ item, section }) => {
            const text = normalize(`${item.label} ${section} ${this.searchAliases[item.routerLink?.[0]] || ''}`);
            return terms.every(term => text.includes(term));
        });
    }

    generateMenu() {
        const role = this.authService.getRole();
        const boardRole = (this.authService.getBoardRole() || '').toUpperCase();

        // Access belongs to each destination, independently of its visual section.
        // Moving a link must not grant or remove permissions inherited from the old menu.
        let allowed: string[];
        if (role === 'admin') {
            allowed = ['dashboard', 'usuarios', 'medidores', 'lecturas', 'facturacion', 'caja',
                'rubros', 'reuniones', 'configuracion', 'inventario', 'reportes', 'respaldos', 'admin'];
        } else if (role === 'board' && boardRole.includes('PRESIDENTE')) {
            allowed = ['dashboard', 'usuarios', 'medidores', 'reuniones', 'configuracion', 'inventario', 'reportes', 'respaldos'];
        } else if (role === 'board' && boardRole.includes('TESORERO')) {
            allowed = ['dashboard', 'caja', 'facturacion', 'rubros', 'lecturas', 'reportes'];
        } else if (role === 'board' && boardRole.includes('SECRETAR')) {
            allowed = ['usuarios', 'medidores', 'lecturas', 'reuniones'];
        } else if (role === 'board') {
            allowed = ['dashboard', 'usuarios', 'medidores', 'reuniones', 'reportes'];
        } else {
            allowed = ['dashboard'];
        }

        const link = (access: string, label: string, icon: string, path: string) => ({
            access, label, icon: 'pi ' + icon, routerLink: ['/layout/' + path]
        });
        const sections = [
            { id: 'dashboard', label: 'Inicio', icon: 'pi pi-home', links: [
                link('dashboard', 'Inicio', 'pi-home', 'dashboard')
            ] },
            { id: 'usuarios', label: 'Socios', icon: 'pi pi-users', links: [
                link('usuarios', 'Socios', 'pi-users', 'usuarios')
            ] },
            { id: 'medidores', label: 'Medidores', icon: 'pi pi-gauge', links: [
                link('medidores', 'Ver medidores', 'pi-list', 'medidores'),
                link('medidores', 'Asignar medidor a socio', 'pi-plus-circle', 'asignar-medidores')
            ] },
            { id: 'lecturas', label: 'Registrar lecturas', icon: 'pi pi-chart-line', links: [
                link('lecturas', 'Registrar lecturas', 'pi-chart-line', 'ingreso-lecturas')
            ] },
            { id: 'facturacion', label: 'Cobros y deudas', icon: 'pi pi-wallet', links: [
                link('facturacion', 'Cobrar facturas', 'pi-wallet', 'facturas'),
                link('facturacion', 'Cuentas por cobrar', 'pi-file-edit', 'convenios'),
                link('caja', 'Anticipos de socios', 'pi-money-bill', 'anticipos')
            ] },
            { id: 'caja', label: 'Caja y bancos', icon: 'pi pi-money-bill', links: [
                link('caja', 'Saldo y movimientos', 'pi-calculator', 'estado-caja'),
                link('caja', 'Registrar gastos', 'pi-minus-circle', 'registro-egresos'),
                link('caja', 'Otros ingresos', 'pi-plus-circle', 'ingresos-extra'),
                link('caja', 'Cuentas bancarias', 'pi-building', 'cuentas-bancarias'),
                link('caja', 'Cierres de caja', 'pi-chart-pie', 'cortes-caja'),
                link('configuracion', 'Tipos de gastos', 'pi-tags', 'categorias-egresos')
            ] },
            { id: 'tarifas', label: 'Tarifas y cargos', icon: 'pi pi-dollar', links: [
                link('configuracion', 'Tarifas de agua', 'pi-dollar', 'tarifas'),
                link('rubros', 'Cargos adicionales', 'pi-plus-circle', 'rubros-adicionales')
            ] },
            { id: 'junta', label: 'Junta y reuniones', icon: 'pi pi-calendar', links: [
                link('reuniones', 'Sesiones y asistencia', 'pi-calendar', 'reuniones'),
                link('reuniones', 'Valores de multas', 'pi-dollar', 'configuracion/multas'),
                link('configuracion', 'Directiva de la junta', 'pi-id-card', 'directiva')
            ] },
            { id: 'inventario', label: 'Inventario y bienes', icon: 'pi pi-box', links: [
                link('inventario', 'Inventario y bienes', 'pi-box', 'inventario')
            ] },
            { id: 'reportes', label: 'Reportes', icon: 'pi pi-chart-bar', links: [
                link('reportes', 'Reportes generales', 'pi-file', 'reportes'),
                link('reportes', 'Reportes financieros', 'pi-dollar', 'reportes-financieros')
            ] },
            { id: 'sistema', label: 'Sistema y seguridad', icon: 'pi pi-shield', links: [
                link('admin', 'Accesos al sistema', 'pi-users', 'configuracion/usuarios-sistema'),
                link('respaldos', 'Copias de seguridad', 'pi-database', 'respaldos')
            ] }
        ];

        this.items = sections.flatMap(section => {
            const links = section.links.filter(item => allowed.includes(item.access));
            if (!links.length) return [];
            // A section with one allowed destination is a direct link with that destination's name.
            if (links.length === 1) {
                const { access, ...item } = links[0];
                return [{ ...item, id: section.id }];
            }
            return [{ id: section.id, label: section.label, icon: section.icon,
                items: links.map(({ access, ...item }) => item) } as MenuItem];
        });
    }

    logout() {
        this.confirmService.confirm({
            header: 'Cerrar Sesión',
            message: '¿Está seguro de que desea cerrar sesión en YakuGest?',
            acceptLabel: 'Salir',
            rejectLabel: 'Cancelar',
            accept: () => {
                this.authService.logout();
            }
        });
    }
}
