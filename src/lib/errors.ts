export type ErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "INSUFFICIENT_STOCK"
  | "RATE_LIMITED"
  | "DATABASE_UNAVAILABLE"
  | "INTERNAL_ERROR";

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly statusCode: number;
  readonly details?: Record<string, string[]>;

  constructor(code: ErrorCode, message: string, statusCode: number, details?: Record<string, string[]>) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

export class ValidationError extends AppError {
  constructor(message = "Invalid input.", details?: Record<string, string[]>) {
    super("VALIDATION_ERROR", message, 400, details);
    this.name = "ValidationError";
  }
}

export class AuthenticationError extends AppError {
  constructor(message = "Authentication required.") {
    super("UNAUTHENTICATED", message, 401);
    this.name = "AuthenticationError";
  }
}

export class AuthorizationError extends AppError {
  constructor(message = "You do not have permission to perform this action.") {
    super("FORBIDDEN", message, 403);
    this.name = "AuthorizationError";
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Resource not found.") {
    super("NOT_FOUND", message, 404);
    this.name = "NotFoundError";
  }
}

export class ConflictError extends AppError {
  constructor(message = "Conflict with current state.") {
    super("CONFLICT", message, 409);
    this.name = "ConflictError";
  }
}

export class InsufficientStockError extends AppError {
  readonly variantId?: number;
  readonly available?: number;

  constructor(message = "Insufficient stock for one or more items.", opts?: { variantId?: number; available?: number }) {
    super("INSUFFICIENT_STOCK", message, 409);
    this.name = "InsufficientStockError";
    this.variantId = opts?.variantId;
    this.available = opts?.available;
  }
}

export class RateLimitError extends AppError {
  readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number, message = "Too many attempts. Please try again later.") {
    super("RATE_LIMITED", message, 429);
    this.name = "RateLimitError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class DatabaseUnavailableError extends AppError {
  constructor(message = "Database service is currently unavailable.") {
    super("DATABASE_UNAVAILABLE", message, 503);
    this.name = "DatabaseUnavailableError";
  }
}
