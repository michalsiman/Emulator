/* No C library in the WebAssembly build: the compiler's own memory instructions are enough. */
#ifndef STRING_H
#define STRING_H
#define memset __builtin_memset
#define memcpy __builtin_memcpy
#endif
