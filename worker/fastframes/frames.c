// Specialization of the Pillow RGB bicubic calculation for 2x Studio captures.
// See docs/research/faster-video-frames.md for the sampling contract.
#define PY_SSIZE_T_CLEAN
#include <Python.h>
#include <math.h>
#include <stdint.h>

enum { WIDTH = 3840, HEIGHT = 2160, TILE = 24, MAX_TAPS = 10, ONE = 1 << 22 };
typedef struct {
    uint8_t r, g, b;
} Pixel;
typedef struct {
    int first, count, weight[MAX_TAPS];
} Filter;
typedef struct {
    int begin, end;
} Range;

static double cubic(double x) {
    x = fabs(x);
    if (x < 1)
        return (1.5 * x - 2.5) * x * x + 1;
    if (x < 2)
        return -0.5 * (((x - 5) * x + 8) * x - 4);
    return 0;
}

// Group output pixels by the source tile containing their first contributing
// sample. The crop endpoints and their difference have float32 precision.
static int filters(Filter *table, Range *ranges, int source, int dest, float lo, float hi) {
    double scale = (double)(hi - lo) / dest;
    if (!(lo >= 0 && hi <= source && scale >= 1 && scale <= 2.5))
        return 0;
    double inv = 1.0 / scale;
    for (int i = 0; i < dest; i++) {
        double center = lo + (i + 0.5) * scale;
        int left = (int)(center - 2 * scale + 0.5);
        int right = (int)(center + 2 * scale + 0.5);
        Filter *f = table + i;
        f->first = left < 0 ? 0 : left;
        f->count = (right > source ? source : right) - f->first;
        if (f->count <= 0 || f->count > MAX_TAPS)
            return 0;
        double weights[MAX_TAPS], sum = 0;
        for (int j = 0; j < f->count; j++) {
            weights[j] = cubic((f->first + j - center + 0.5) * inv);
            sum += weights[j];
        }
        int total = 0;
        for (int j = 0; j < f->count; j++) {
            f->weight[j] = (int)round(weights[j] / sum * ONE);
            total += f->weight[j];
        }
        // Constant samples must round back to their original byte.
        if (abs(total - ONE) * 255 >= ONE / 2)
            return 0;
        Range *r = ranges + f->first / TILE;
        if (!r->end)
            r->begin = i;
        if (i - r->begin >= TILE)
            return 0;
        r->end = i + 1;
    }
    return 1;
}

static inline uint8_t clip(int x) { return x < 0 ? 0 : x >= 256 * ONE ? 255 : (uint8_t)(x >> 22); }

static inline Pixel sample(const Pixel *p, int stride, const Filter *f) {
    int r = ONE / 2, g = ONE / 2, b = ONE / 2;
    for (int i = 0; i < f->count; i++) {
        int w = f->weight[i];
        r += p[i * stride].r * w;
        g += p[i * stride].g * w;
        b += p[i * stride].b * w;
    }
    Pixel result = {clip(r), clip(g), clip(b)};
    return result;
}

// Include every tap that could reach beyond this tile, even at fractional zoom.
static int uniform(const Pixel *src, int x, int y) {
    int width = Py_MIN(TILE + MAX_TAPS - 1, WIDTH - x);
    int height = Py_MIN(TILE + MAX_TAPS - 1, HEIGHT - y);
    const Pixel *first = src + y * WIDTH + x;
    if (memcmp(first, first + 1, (width - 1) * sizeof(Pixel)))
        return 0;
    for (int j = 1; j < height; j++)
        if (memcmp(first, first + j * WIDTH, width * sizeof(Pixel)))
            return 0;
    return 1;
}

// Build the mask once per picture, outside the frame loop.
static PyObject *flat_tiles(PyObject *self, PyObject *args) {
    const char *src;
    Py_ssize_t length;
    if (!PyArg_ParseTuple(args, "y#", &src, &length))
        return NULL;
    if (length != WIDTH * HEIGHT * sizeof(Pixel)) {
        PyErr_SetString(PyExc_ValueError, "Expected 3840x2160 RGB");
        return NULL;
    }
    PyObject *mask = PyBytes_FromStringAndSize(NULL, WIDTH / TILE * (HEIGHT / TILE));
    if (!mask)
        return NULL;
    char *p = PyBytes_AS_STRING(mask);
    for (int y = 0; y < HEIGHT; y += TILE)
        for (int x = 0; x < WIDTH; x += TILE)
            *p++ = uniform((const Pixel *)src, x, y);
    return mask;
}

static void draw(const Pixel *src, const char *mask, Pixel *dst, int width, Filter *fx, Filter *fy,
                 Range *xs, Range *ys) {
    Pixel strip[(TILE + MAX_TAPS) * TILE];
    for (int j = 0; j < HEIGHT / TILE; j++) {
        Range rows = ys[j];
        if (!rows.end)
            continue;
        // First taps are monotone and share one TILE-row span. The last
        // filter can extend up to MAX_TAPS - 1 rows beyond it.
        int first = fy[rows.begin].first;
        Filter last = fy[rows.end - 1];
        int end = last.first + last.count;
        for (int i = 0; i < WIDTH / TILE; i++) {
            Range cols = xs[i];
            if (!cols.end)
                continue;
            if (mask[j * (WIDTH / TILE) + i]) {
                Pixel color = src[j * TILE * WIDTH + i * TILE];
                for (int y = rows.begin; y < rows.end; y++)
                    for (int x = cols.begin; x < cols.end; x++)
                        dst[y * width + x] = color;
                continue;
            }
            for (int y = first; y < end; y++)
                for (int x = cols.begin; x < cols.end; x++)
                    strip[(y - first) * TILE + x - cols.begin] =
                        sample(src + y * WIDTH + fx[x].first, 1, fx + x);
            for (int y = rows.begin; y < rows.end; y++)
                for (int x = cols.begin; x < cols.end; x++)
                    dst[y * width + x] =
                        sample(&strip[(fy[y].first - first) * TILE + x - cols.begin], TILE, fy + y);
        }
    }
}

static PyObject *resize(PyObject *self, PyObject *args) {
    const char *src, *mask;
    Py_ssize_t length, tiles;
    int w, h;
    float l, t, r, b;
    if (!PyArg_ParseTuple(args, "y#y#(ii)(ffff)", &src, &length, &mask, &tiles, &w, &h, &l, &t, &r, &b))
        return NULL;
    Filter fx[1920], fy[1080];
    Range xs[WIDTH / TILE] = {0}, ys[HEIGHT / TILE] = {0};
    if (length != WIDTH * HEIGHT * sizeof(Pixel) || tiles != WIDTH / TILE * (HEIGHT / TILE) ||
        !((w == 1920 && h == 1080) || (w == 1696 && h == 954)) || !filters(fx, xs, WIDTH, w, l, r) ||
        !filters(fy, ys, HEIGHT, h, t, b)) {
        PyErr_SetString(PyExc_ValueError, "Invalid Studio frame or crop");
        return NULL;
    }
    PyObject *output = PyBytes_FromStringAndSize(NULL, w * h * sizeof(Pixel));
    if (!output)
        return NULL;
    Pixel *dst = (Pixel *)PyBytes_AS_STRING(output);
    Py_BEGIN_ALLOW_THREADS draw((const Pixel *)src, mask, dst, w, fx, fy, xs, ys);
    Py_END_ALLOW_THREADS return output;
}

static PyMethodDef methods[] = {
    {"flat_tiles", flat_tiles, METH_VARARGS,
     "Identify constant-color source tiles including filter support."},
    {"resize", resize, METH_VARARGS, "Crop a Studio screenshot and return bicubic RGB bytes."},
    {NULL, NULL, 0, NULL}};
static struct PyModuleDef module = {PyModuleDef_HEAD_INIT, "lesson_frames", NULL, -1, methods};
PyMODINIT_FUNC PyInit_lesson_frames(void) { return PyModule_Create(&module); }
