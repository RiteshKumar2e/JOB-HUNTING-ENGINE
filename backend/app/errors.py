class AppError(Exception):
    """An error that is safe to show to the user."""

    def __init__(self, message: str, code: str = "BAD_REQUEST", status: int = 400, **extra):
        super().__init__(message)
        self.message, self.code, self.status, self.extra = message, code, status, extra


class NotFound(AppError):
    def __init__(self, what: str):
        super().__init__(f"{what} not found", "NOT_FOUND", 404)


class NeedsSetup(AppError):
    def __init__(self, message: str, code: str = "NEEDS_SETUP", **extra):
        super().__init__(message, code, 409, **extra)
