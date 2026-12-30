class PlannerError(Exception):
    """A problem the user can read about and act on."""

    def __init__(self, message: str, *, status: int = 422):
        super().__init__(message)
        self.message = message
        self.status = status


class UpstreamError(PlannerError):
    """A routing, weather or place-search service failed."""

    def __init__(self, message: str):
        super().__init__(message, status=502)
