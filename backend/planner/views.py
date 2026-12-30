from rest_framework.decorators import api_view
from rest_framework.response import Response
from rest_framework.views import exception_handler as drf_exception_handler

from .serializers import HeatmapSerializer, TripSerializer
from .services import corridor, geocoding, trip
from .services.errors import PlannerError


def exception_handler(error, context):
    if isinstance(error, PlannerError):
        return Response({"detail": error.message}, status=error.status)
    return drf_exception_handler(error, context)


@api_view(["GET"])
def health(request):
    return Response({"status": "ok"})


@api_view(["GET"])
def places(request):
    query = request.query_params.get("q", "").strip()[:100]
    return Response({"results": geocoding.search(query) if len(query) >= 2 else []})


@api_view(["POST"])
def plan(request):
    serializer = TripSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    return Response(trip.plan(serializer.to_trip()))


@api_view(["POST"])
def heatmap(request):
    serializer = HeatmapSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    return Response(
        corridor.heatmap(serializer.to_corridor(), data["departure_utc"], data["load_lb"])
    )
