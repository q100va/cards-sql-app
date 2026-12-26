import { HttpClient } from '@angular/common/http';
import { TranslateLoader } from '@ngx-translate/core';
import { Observable } from 'rxjs';

export class PublicTranslateLoader implements TranslateLoader {
  constructor(private http: HttpClient) {}
  getTranslation(lang: string): Observable<Record<string, any>> {
    // Locale URLs stay the same across deployments. Revalidate before using a cached dictionary.
    return this.http.get<Record<string, any>>(`/i18n/${lang}.json`, { headers: { 'Cache-Control': 'no-cache' } });
  }
}
