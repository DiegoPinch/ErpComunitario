import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { environment } from '../../../environments/environment';
import { DbEnvironmentService } from '../services/db-environment.service';

export const apiUrlInterceptor: HttpInterceptorFn = (req, next) => {
  const isApiRequest = req.url.startsWith(environment.apiUrl) || req.url.startsWith('/api/');
  if (!isApiRequest) {
    return next(req);
  }

  const dbEnvService = inject(DbEnvironmentService);
  let targetUrl = req.url;

  if (
    typeof window !== 'undefined' &&
    window.location?.hostname &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1' &&
    req.url.startsWith('http://localhost:') &&
    req.url.startsWith(environment.apiUrl)
  ) {
    targetUrl = `${window.location.origin}/api${req.url.slice(environment.apiUrl.length)}`;
  }

  return next(
    req.clone({
      url: targetUrl,
      setHeaders: {
        'X-Db-Env': dbEnvService.getEnvironment()
      }
    })
  );
};
