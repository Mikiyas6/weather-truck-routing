from datetime import datetime

from rest_framework import serializers

from .services.corridor import MAX_CELLS, STEPS, Corridor
from .services.trip import Trip

MAX_LOAD_LB = 80_000


class PlaceSerializer(serializers.Serializer):
    lat = serializers.FloatField(min_value=24, max_value=50)
    lon = serializers.FloatField(min_value=-126, max_value=-66)


class TripSerializer(serializers.Serializer):
    origin = PlaceSerializer()
    destination = PlaceSerializer()
    departure = serializers.RegexField(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$")
    load_lb = serializers.FloatField(min_value=0, max_value=MAX_LOAD_LB)
    interval_miles = serializers.ChoiceField(choices=[10, 25, 50])

    def validate_departure(self, value):
        try:
            return datetime.fromisoformat(value)
        except ValueError as error:
            raise serializers.ValidationError("Enter a real date and time.") from error

    def to_trip(self) -> Trip:
        data = self.validated_data
        return Trip(
            origin=(data["origin"]["lat"], data["origin"]["lon"]),
            destination=(data["destination"]["lat"], data["destination"]["lon"]),
            departure=data["departure"],
            load_lb=data["load_lb"],
            interval_miles=int(data["interval_miles"]),
        )


class CorridorSerializer(serializers.Serializer):
    step = serializers.ChoiceField(choices=STEPS)
    cells = serializers.ListField(
        child=serializers.ListField(
            child=serializers.IntegerField(min_value=-4000, max_value=4000),
            min_length=2,
            max_length=2,
        ),
        min_length=1,
        max_length=MAX_CELLS * 4,
    )


class HeatmapSerializer(serializers.Serializer):
    departure_utc = serializers.DateTimeField()
    load_lb = serializers.FloatField(min_value=0, max_value=MAX_LOAD_LB)
    corridor = CorridorSerializer()

    def to_corridor(self) -> Corridor:
        data = self.validated_data["corridor"]
        return Corridor(float(data["step"]), [tuple(cell) for cell in data["cells"]])
