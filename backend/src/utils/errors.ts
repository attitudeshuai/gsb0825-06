export class ServiceError extends Error {
  statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'ServiceError';
    this.statusCode = statusCode;
  }
}

export function badRequestError(message: string): ServiceError {
  return new ServiceError(400, message);
}

export function notFoundError(message: string): ServiceError {
  return new ServiceError(404, message);
}

export function forbiddenError(message: string): ServiceError {
  return new ServiceError(403, message);
}
