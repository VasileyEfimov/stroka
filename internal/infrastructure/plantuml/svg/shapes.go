package svg

import (
	"fmt"
	"io"
)

// Database и Queue используются одинаково в последовательностях и deployment.
func Database(w io.Writer, x, y, width, height int, fill string) {
	fmt.Fprintf(w, `<path d="M%d %d v%d a%d 8 0 0 0 %d 0 v-%d" fill="%s"/><ellipse cx="%d" cy="%d" rx="%d" ry="8" fill="%s"/>`, x, y+8, height-16, width/2, width, height-16, fill, x+width/2, y+8, width/2, fill)
}

// Queue — горизонтальный цилиндр: контур корпуса и эллипс торца имеют
// общие крайние точки. Скругленный прямоугольник здесь давал лишние дуги.
func Queue(w io.Writer, x, y, width, height int, fill string) {
	radius := min(12, width/4)
	left, right, cy := x+radius, x+width-radius, float64(y)+float64(height)/2
	fmt.Fprintf(w, `<g data-shape="queue"><path d="M%d %d H%d A%d %g 0 0 1 %d %d H%d A%d %g 0 0 1 %d %d Z" fill="%s"/><ellipse cx="%d" cy="%g" rx="%d" ry="%g" fill="%s"/></g>`, left, y, right, radius, float64(height)/2, right, y+height, left, radius, float64(height)/2, left, y, fill, right, cy, radius, float64(height)/2, fill)
}

// Collections рисует стопку карточек в границах узла, общих для обоих движков.
func Collections(w io.Writer, x, y, width, height int, fill string) {
	fmt.Fprintf(w, `<g data-shape="collections" fill="%s"><rect x="%d" y="%d" width="%d" height="%d"/><rect x="%d" y="%d" width="%d" height="%d"/></g>`, fill, x+6, y, width-6, height-6, x, y+6, width-6, height-6)
}

// Cloud сохраняет высоту дуг при росте числа строк и связей.
// Прямые боковые участки совпадают с границами узла в раскладке.
func Cloud(w io.Writer, x, y, width, height int, fill string) {
	fmt.Fprintf(w, `<path data-shape="cloud" transform="translate(%d %d)" fill="%s" d="M0 36 `, x, y, fill)
	fmt.Fprintf(w, `Q0 14 %d 20 Q%d 0 %d 14 Q%d -14 %d 14 Q%d 0 %d 20 Q%d 14 %d 36 `,
		width/8, width/5, width/3, width/2, width*2/3, width*4/5, width*7/8, width, width)
	fmt.Fprintf(w, `V%d q0 28 -%d 16 q-%d 26 -%d 10 Q%d %d %d %d Q%d %d %d %d Q0 %d 0 %d Z"/>`,
		height-36, width/8, width/12, width/4, width/2, height+10, width*3/8, height-10,
		width/5, height+6, width/8, height-20, height-8, height-36)
}
