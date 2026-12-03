import pytest

import config
import location

ROUTE = [{"pos_m": 0.0, "lat": 12.0, "lon": 76.0}, {"pos_m": 1.2, "lat": 12.6, "lon": 76.3}]


def test_chainage():
    assert location.chainage_km(0.0) == config.BASE_CHAINAGE_KM
    assert location.chainage_km(0.60) == pytest.approx(12.6)
    assert location.chainage_km(1.20) == pytest.approx(13.2)


@pytest.mark.parametrize("pos, lat, lon", [(0.0, 12.0, 76.0), (0.6, 12.3, 76.15), (1.2, 12.6, 76.3),
                                           (-0.5, 12.0, 76.0), (2.0, 12.6, 76.3)])   # clamped past both ends
def test_route_interpolation(pos, lat, lon):
    assert location.route_latlon(pos, ROUTE) == pytest.approx((lat, lon))


def test_config_route_ends_and_points():
    first, last = config.ROUTE_POINTS[0], config.ROUTE_POINTS[-1]
    assert location.route_latlon(first["pos_m"]) == pytest.approx((first["lat"], first["lon"]))
    assert location.route_latlon(last["pos_m"]) == pytest.approx((last["lat"], last["lon"]))


def test_gps_fields_win():
    loc = location.locate({"track_section": "S05", "pos_m": 0.6, "gps_lat": 12.9716, "gps_lon": 77.5946})
    assert (loc["lat"], loc["lon"]) == (12.9716, 77.5946)
    assert loc["landmark"] == config.SECTIONS["S05"]["landmark"]


def test_defect_bin():
    assert location.defect_bin(0.60) == 30
    assert location.defect_bin(0.61) == 31        # half rounds up (Python round() would give 30)
    assert location.locate({"track_section": "S05", "pos_m": 0.6})["defect_bin"] == 30
