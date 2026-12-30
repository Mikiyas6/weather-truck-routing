from rest_framework.decorators import api_view
from rest_framework.response import Response
from rest_framework.views import exception_handler as drf_exception_handler

from .serializers import TripSerializer
from .services import trip
from .services.errors import PlannerError


def exception_handler(error, context):
    if isinstance(error, PlannerError):
        return Response({"detail": error.message}, status=error.status)
    return drf_exception_handler(error, context)


@api_view(["GET"])
def health(request):
    return Response({"status": "ok"})


@api_view(["POST"])
def plan(request):
    serializer = TripSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    return Response(trip.plan(serializer.to_trip()))
