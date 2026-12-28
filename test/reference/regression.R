# Curves and lines for scatter plots: lm, loess, and hand-written Deming and
# Passing-Bablok regression (the packages with them are not available here).
library(jsonlite)
set.seed(23)
n <- 40
x <- round(runif(n, 1, 20), 2)
data <- list(
  x = x, y = round(3 + 0.9 * x - 0.03 * x^2 + rnorm(n, 0, 1.1), 3), w = round(runif(n, 0.2, 5), 2), g = rep(c("a", "b", "c"), length.out = n)
)
data$y[data$g == "b"] <- data$y[data$g == "b"] + 0.15 * x[data$g == "b"]
at <- c(1.5, 6, 11.3, 19)

polynomial <- function(degree, w = NULL) {
  f <- if (is.null(w)) lm(y ~ poly(x, degree, raw = TRUE), data = data) else lm(y ~ poly(x, degree, raw = TRUE), data = data, weights = w)
  s <- summary(f); ci <- confint(f)
  p <- suppressWarnings(predict(f, data.frame(x = at), interval = "confidence")); q <- suppressWarnings(predict(f, data.frame(x = at), interval = "prediction", level = 0.9))
  list(degree = degree, coef = unname(coef(f)), se = unname(s$coefficients[, 2]), p = unname(s$coefficients[, 4]), low = unname(ci[, 1]), high = unname(ci[, 2]), sigma = s$sigma,
       r2 = s$r.squared, adjusted = s$adj.r.squared, f = unname(s$fstatistic[1]), fp = unname(pf(s$fstatistic[1], s$fstatistic[2], s$fstatistic[3], lower.tail = FALSE)),
       at = at, fit = unname(p[, 1]), confLow = unname(p[, 2]), confHigh = unname(p[, 3]), predLow = unname(q[, 2]), predHigh = unname(q[, 3]))
}
curve <- function(x, y, span, degree, statistics = "exact") {
  f <- loess(y ~ x, span = span, degree = degree, control = loess.control(surface = "direct", statistics = statistics))
  new <- seq(min(x), max(x), length.out = 9)
  p <- predict(f, data.frame(x = new), se = TRUE)
  list(x = x, y = y, span = span, degree = degree, at = new, fit = unname(p$fit), se = unname(p$se.fit), df = p$df, sigma = f$s, enp = f$enp, trace = f$trace.hat)
}
tied <- round(runif(60, 0, 12)); ties <- list(x = tied, y = round(sin(tied / 2) + rnorm(60, 0, 0.3), 3))
xl <- sort(round(runif(600, 0, 100), 3)); long <- list(x = xl, y = round(5 + 3 * sin(xl / 12) + rnorm(600), 3))

deming <- function(x, y, lambda) {
  fit <- function(x, y) {
    sx <- var(x); sy <- var(y); sxy <- cov(x, y)
    # lambda: error variance of y divided by that of x.
    b <- (sy - lambda * sx + sqrt((sy - lambda * sx)^2 + 4 * lambda * sxy^2)) / (2 * sxy)
    c(mean(y) - b * mean(x), b)
  }
  n <- length(x); whole <- fit(x, y)
  loo <- t(sapply(seq_len(n), function(i) fit(x[-i], y[-i])))
  pseudo <- n * matrix(whole, n, 2, byrow = TRUE) - (n - 1) * loo
  se <- apply(pseudo, 2, sd) / sqrt(n)
  half <- qt(0.975, n - 2) * se
  list(lambda = lambda, intercept = whole[1], slope = whole[2], se = se, interceptCi = whole[1] + c(-1, 1) * half[1], slopeCi = whole[2] + c(-1, 1) * half[2])
}
# Passing & Bablok 1983, equations as printed.
passing <- function(x, y, level = 0.95) {
  n <- length(x); s <- c()
  for (i in 1:(n - 1)) for (j in (i + 1):n) {
    dx <- x[i] - x[j]; dy <- y[i] - y[j]
    if (dx == 0 && dy == 0) next
    v <- if (dx == 0) sign(dy) * Inf else dy / dx
    if (abs(v + 1) < 1e-9) next
    s <- c(s, v)
  }
  s <- sort(s); N <- length(s); K <- sum(s < -1)
  b <- if (N %% 2) s[(N + 1) / 2 + K] else mean(s[c(N / 2 + K, N / 2 + 1 + K)])
  C <- qnorm(1 - (1 - level) / 2) * sqrt(n * (n - 1) * (2 * n + 5) / 18)
  M1 <- round((N - C) / 2); M2 <- N - M1 + 1
  bl <- s[M1 + K]; bu <- s[M2 + K]
  a <- median(y - b * x)
  # Linearity: cusum of the signs along the line.
  r <- y - a - b * x; tol <- 1e-9 * max(abs(y)); up <- r > tol; down <- r < -tol
  score <- ifelse(up, sqrt(sum(down) / sum(up)), ifelse(down, -sqrt(sum(up) / sum(down)), 0))
  d <- (y + x / b - a) / sqrt(1 + 1 / b^2)
  h <- max(abs(cumsum(score[order(d)]))) / sqrt(sum(down) + 1)
  kolmogorov <- 2 * sum((-1)^(0:100) * exp(-2 * (1:101)^2 * h^2))
  list(x = x, y = y, slope = b, intercept = a, slopeCi = c(bl, bu), interceptCi = c(median(y - bu * x), median(y - bl * x)), cusum = h, cusumP = min(1, kolmogorov))
}
mx <- round(rlnorm(45, 3, 0.5), 1); my <- round(1.5 + 1.08 * mx * exp(rnorm(45, 0, 0.06)) + rnorm(45, 0, 0.8), 1)
hx <- round(runif(12, 10, 20)); hy <- round(hx + rnorm(12, 0, 1.5))
bx <- round(rnorm(300, 100, 15), 2); by <- round(0.96 * bx + 6 + rnorm(300, 0, 4), 2)

groups <- function(d, own = rep(1, nrow(d))) {
  same <- lm(y ~ x, data = d, weights = own); parallel <- lm(y ~ x + g, data = d, weights = own); full <- lm(y ~ x * g, data = d, weights = own)
  a <- anova(parallel, full); b <- anova(same, parallel)
  list(slopes = list(f = a$F[2], df1 = a$Df[2], df2 = a$Res.Df[2], p = a[["Pr(>F)"]][2]), levels = list(f = b$F[2], df1 = b$Df[2], df2 = b$Res.Df[2], p = b[["Pr(>F)"]][2]),
       commonSlope = unname(coef(parallel)["x"]))
}
d <- as.data.frame(data)
cat(toJSON(list(data = data, poly = lapply(1:3, polynomial), weighted = lapply(1:2, polynomial, w = data$w),
  loess = list(curve(data$x, data$y, 0.75, 2), curve(data$x, data$y, 0.5, 1), curve(ties$x, ties$y, 0.75, 2), curve(ties$x, ties$y, 1.5, 2), curve(long$x, long$y, 0.3, 2)),
  deming = c(list(x = mx, y = my), list(fits = list(deming(mx, my, 1), deming(mx, my, 2.5)))),
  passing = list(passing(mx, my), passing(hx, hy), passing(bx, by)),
  ancova = list(plain = groups(d), weighted = groups(d, data$w), two = groups(droplevels(d[d$g != "c", ])))),
  auto_unbox = TRUE, digits = I(17), na = "null"))
