// Region -> URC code arrays. Edit here and restart the backend; the list is synced into the database on startup.
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String(a + i));

export const URC_ARRAYS = {
  North: range(1, 10),
  South: range(11, 20),
  East: range(21, 30),
  West: range(31, 40),
  Center: range(41, 50),
};