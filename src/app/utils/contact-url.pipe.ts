import { Pipe, PipeTransform, Injectable } from '@angular/core';
import { vkContactLink } from '../../../shared/schemas/vk-contact';

@Injectable({ providedIn: 'root' })
@Pipe({ name: 'contactUrl', standalone: true, pure: true })
export class ContactUrlPipe implements PipeTransform {
  transform(value: string, type: string): string {
    if (!value) return '';
    switch (type) {
      case 'vKontakte': return vkContactLink(value);
      case 'instagram': return `https://www.instagram.com/${value}`;
      case 'facebook':  return `https://www.facebook.com/${value}`;
      default:          return value;
    }
  }
}
