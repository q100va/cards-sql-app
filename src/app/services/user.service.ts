import { Injectable, inject } from '@angular/core';
import {
  HttpClient,
  HttpContext,
  HttpErrorResponse,
  HttpParams,
} from '@angular/common/http';
import { catchError, map, Observable, throwError } from 'rxjs';
import { environment } from '../../environments/environment';

import {
  Duplicates,
  UserDraft,
  UserDeletingData,
  UserRestoringData,
  UserChangingData,
  UserOutdatingData,
  OwnerMainService,
  UpdatedOwnerData,
  User,
  RelationPick
} from '../interfaces/advanced-model';

import { AllFilterParameters } from '../interfaces/base-list';

import {
  validateNoSchemaResponse,
  validateResponse,
} from '../utils/validate-response';
import { ApiResponse, RawApiResponse } from '../interfaces/api-response';
import { MessageWrapperService } from './message.service';
import z from 'zod';
import { adminPasswordResetResponseSchema, userSchema, usersSchema } from '../../../shared/schemas/user.schema';
import { PRIVATE_CREDENTIAL_WRITE } from './auth.service';
import { ValidationError } from '../utils/validate-response';
import { duplicatesSchema } from '../../../shared/schemas/common.schema';
import * as ctrl from '../utils/common-ctrls';

export interface UserMainService
  extends OwnerMainService<
    User,
    UserDraft,
    UserChangingData,
    UserRestoringData,
    UserOutdatingData,
    UserDeletingData,
    { list: User[]; length: number }
  > {
  checkUserName(
    userName: string,
    id: number | null
  ): Observable<ApiResponse<boolean>>;
}

@Injectable({
  providedIn: 'root',
})
export class UserService implements UserMainService {
  private http = inject(HttpClient);
  private readonly BASE_URL = `${environment.apiUrl}/api/users`;
  private handleError = (error: HttpErrorResponse) => throwError(() => error);

  constructor(private msgWrapper: MessageWrapperService) {}

  getOwnerName(owner: User) {
    return owner.userName;
  }

  checkUserName(
    userName: string,
    id: number | null
  ): Observable<ApiResponse<boolean>> {
    let params = new HttpParams().set('userName', userName);
    if (id != null) params = params.set('id', String(id));
    return this.http
      .get<RawApiResponse>(`${this.BASE_URL}/check-user-name`, {
        params,
      })
      .pipe(
        validateResponse(z.boolean()),
        this.msgWrapper.messageTap('warn', {
          source: 'CreateUserDialog',
          stage: 'checkUserName',
          name: userName,
        }),
        catchError(this.handleError)
      );
  }

  checkOwnerData(ownerDraft: UserDraft): Observable<ApiResponse<Duplicates>> {
    let body = {
      id: ownerDraft.id,
      firstName: ownerDraft.firstName,
      lastName: ownerDraft.lastName,
      contacts: ownerDraft.draftContacts,
    };
    return this.http
      .post<RawApiResponse>(`${this.BASE_URL}/check-user-data/`, body)
      .pipe(validateResponse(duplicatesSchema), catchError(this.handleError));
  }

  saveOwner(ownerDraft: UserDraft): Observable<ApiResponse<string>> {
    return this.http
      .post<RawApiResponse>(`${this.BASE_URL}/create-user`, ownerDraft)
      .pipe(
        validateResponse(z.string()),
        this.msgWrapper.messageTap('success', undefined, (res) => ({
          userName: res.data,
        })),
        catchError(this.handleError)
      );
  }

  resetPassword(userId: number): Observable<string> {
    return this.http.patch<unknown>(`${this.BASE_URL}/reset-password`, { userId }, {
      context: new HttpContext().set(PRIVATE_CREDENTIAL_WRITE, true),
    }).pipe(map(response => {
      const result = adminPasswordResetResponseSchema.safeParse(response);
      if (!result.success) throw new ValidationError('ERRORS.INVALID_SCHEMA');
      return result.data.data.temporaryPassword;
    }));
  }

  saveUpdatedOwner(
    id: number,
    updatedOwnerData: UpdatedOwnerData<
      UserChangingData,
      UserRestoringData,
      UserOutdatingData,
      UserDeletingData
    >
  ): Observable<ApiResponse<User>> {
    return this.http
      .post<RawApiResponse>(`${this.BASE_URL}/update-user`, {
        id,
        ...updatedOwnerData,
      })
      .pipe(
        validateResponse(userSchema),
        this.msgWrapper.messageTap('success', undefined, (res) => ({
          userName: res.data.userName,
        })),
        catchError(this.handleError)
      );
  }

  getList(
    allFilterParameters: AllFilterParameters,
    pageSize: number,
    currentPage: number
  ): Observable<ApiResponse<{ list: User[]; length: number }>> {
    const p = { ...allFilterParameters };
    const dto = {
      page: { size: pageSize, number: currentPage },
      sort:
        p.sortParameters.active && p.sortParameters.direction
          ? [
              {
                field: p.sortParameters.active,
                direction: p.sortParameters.direction,
              },
            ]
          : undefined,
      search: ctrl.buildSearch(p.searchValue, p.exactMatch),
      view: ctrl.omitEmpty({
        option: p.viewOption,
        includeOutdated: p.includeOutdated,
      }),
      filters: ctrl.omitEmpty({
        general: ctrl.omitEmpty({
          roles: p.filter.roles!.map((r) => r.id),
          details: p.filter.details.map((d) => d.value),
          dateBeginningRange: ctrl.toIsoRange(p.filter.dateBeginningRange),
          dateRestrictionRange: ctrl.toIsoRange(p.filter.dateRestrictionRange),
          contactTypes: p.filter.contactTypes.map((c) => c.type),
        }),
        address: ctrl.omitEmpty({
          countries: p.addressFilter.countries,
          regions: p.addressFilter.regions,
          districts: p.addressFilter.districts,
          localities: p.addressFilter.localities,
        }),
        mode: ctrl.omitEmpty({
          strictAddress: p.strongAddressFilter,
          strictContact: p.strongContactFilter,
        }),
      }),
    };
    return this.http
      .post<RawApiResponse>(`${this.BASE_URL}/get-users`, dto)
      .pipe(validateResponse(usersSchema), catchError(this.handleError));
  }

  getById(id: number): Observable<ApiResponse<User>> {
    return this.http
      .get<RawApiResponse>(`${this.BASE_URL}/get-user-by-id/${id}`)
      .pipe(validateResponse(userSchema), catchError(this.handleError));
  }

  getUsersPickList(): Observable<RelationPick[]> {
      return this.http
        .get<RawApiResponse>(`${this.BASE_URL}/get-list-of-users`)
        .pipe(
          validateResponse(
            z.array(
              z.object({
                id: z.number().int().positive(),
                name: z.string(),
                isRestricted: z.boolean(),
              }),
            ),
          ),
          map((res: ApiResponse<RelationPick[]>) => res.data),
          catchError(this.handleError),
        );
    }

  checkPossibilityToDeleteOwner(id: number): Observable<ApiResponse<number>> {
    return this.http
      .get<RawApiResponse>(`${this.BASE_URL}/check-user-before-delete/${id}`)
      .pipe(
        validateNoSchemaResponse<number>('isNumber'),
        this.msgWrapper.messageTap(
          'warn',
          (res) => ({
            source: 'UsersList',
            stage: 'checkPossibilityToDeleteUser',
            userId: id,
            amountOfDependencies: res.data,
          }),
          (res) => ({ count: res.data })
        ),
        catchError(this.handleError)
      );
  }

  deleteOwner(id: number): Observable<ApiResponse<null>> {
    return this.http
      .delete<RawApiResponse>(`${this.BASE_URL}/delete-user/${id}`)
      .pipe(
        validateNoSchemaResponse<null>('isNull'),
        this.msgWrapper.messageTap('success'),
        catchError(this.handleError)
      );
  }

  blockOwner(
    id: number,
    causeOfRestriction: string
  ): Observable<ApiResponse<null>> {
    return this.http
      .patch<RawApiResponse>(`${this.BASE_URL}/block-user/`, {
        id,
        causeOfRestriction,
      })
      .pipe(
        validateNoSchemaResponse<null>('isNull'),
        this.msgWrapper.messageTap('success'),
        catchError(this.handleError)
      );
  }

  unblockOwner(id: number): Observable<ApiResponse<null>> {
    return this.http
      .patch<RawApiResponse>(`${this.BASE_URL}/unblock-user/`, { id })
      .pipe(
        validateNoSchemaResponse<null>('isNull'),
        this.msgWrapper.messageTap('success'),
        catchError(this.handleError)
      );
  }
}
