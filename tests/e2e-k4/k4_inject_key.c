/**
 * @file k4_inject_key.c
 * @purpose Inject a real Linux EV_KEY press/release sequence into /dev/input/eventX on Kindle 4.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 1.0.0
 */
#include <errno.h>
#include <fcntl.h>
#include <linux/input.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/time.h>
#include <unistd.h>

static int write_event(int fd, unsigned short type, unsigned short code, int value) {
    struct input_event ev;
    memset(&ev, 0, sizeof(ev));
    gettimeofday(&ev.time, NULL);
    ev.type = type;
    ev.code = code;
    ev.value = value;
    ssize_t written = write(fd, &ev, sizeof(ev));
    if (written != (ssize_t)sizeof(ev)) {
        fprintf(stderr, "write failed (type=%u code=%u val=%d): %s\n",
                type, code, value, strerror(errno));
        return -1;
    }
    return 0;
}

int main(int argc, char **argv) {
    if (argc != 3) {
        fprintf(stderr, "Usage: %s /dev/input/eventX <keycode>\n", argv[0]);
        return 2;
    }

    const char *device = argv[1];
    char *end = NULL;
    long code = strtol(argv[2], &end, 10);
    if (!end || *end != '\0' || code <= 0 || code > 65535) {
        fprintf(stderr, "Invalid keycode: %s\n", argv[2]);
        return 2;
    }

    int fd = open(device, O_WRONLY);
    if (fd < 0) {
        fprintf(stderr, "Cannot open %s: %s\n", device, strerror(errno));
        return 1;
    }

    int rc = 0;
    if (write_event(fd, EV_KEY, (unsigned short)code, 1) < 0 ||
        write_event(fd, EV_SYN, SYN_REPORT, 0) < 0) {
        rc = 1;
    } else {
        usleep(40000);
        if (write_event(fd, EV_KEY, (unsigned short)code, 0) < 0 ||
            write_event(fd, EV_SYN, SYN_REPORT, 0) < 0) {
            rc = 1;
        }
    }

    close(fd);
    return rc;
}
