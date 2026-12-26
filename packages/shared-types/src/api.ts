export interface ApiErrorPayload {
  code: string;
  message: string;
  details?: Record<string, unknown> | Array<unknown>;
}

export interface PaginationMeta {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}

